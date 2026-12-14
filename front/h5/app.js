const app = document.querySelector('#app')
const dialog = document.querySelector('#document')
const imagePath = '/h5/images/'
const mobile = /^1[3-9]\d{9}$/
const steps = ['填写信息', '阅读协议', '签字提交']
let content, session, draft, reportAttempt, reportSaved, busy = false
let smsTimer

function escapeHtml(value = '') {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])
}

function setMessage(message = '') {
  const element = app.querySelector('.message')
  if (element) element.textContent = message
}

async function post(url, data) {
  const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
  if (!response.headers.get('content-type')?.includes('application/json')) throw new Error('服务暂时不可用，请稍后重试')
  const result = await response.json()
  if (!response.ok || result.code !== 200) {
    throw Object.assign(new Error(result.msg || '操作失败，请稍后重试'), { data: result.data })
  }
  return result.data
}

async function submit(button, action) {
  if (busy) return
  busy = true
  const form = button.form
  const fieldset = form?.querySelector('fieldset')
  if (fieldset) fieldset.disabled = true
  button.disabled = true
  setMessage()
  try { await action() } catch (error) { setMessage(error.message) } finally {
    busy = false
    if (fieldset) fieldset.disabled = false
    button.disabled = false
    updateSmsButton()
    if (app.classList.contains('mp-agreement')) updateContractButton()
  }
}

const policy = '<a href="#terms" data-doc="terms">《用户服务协议》</a>和<a href="#privacy" data-doc="privacy">《隐私政策》</a>'
const errorMessage = '<p class="message" role="alert"></p>'
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)
const submissionId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, '0')).join('')
const termsHtml = () => content.TERMS.map(term => `<div class="term">${term.head ? `<div class="term-heading">${escapeHtml(term.head)}</div>` : ''}${escapeHtml(term.text)}</div>`).join('')

function home() {
  const routes = { register: 'contract', report: 'report', supply: 'products' }
  const chevron = `${imagePath}home/chevron.png`
  app.innerHTML = `<div class="body">
    <section class="hero"><img class="hero-art" src="${imagePath}home/hero-art.png" alt=""><img class="hero-wave" src="${imagePath}home/hero-wave.png" alt=""><img class="hero-wave-right" src="${imagePath}home/hero-wave-right.png" alt="">
    <div class="hero-copy"><div class="hero-title">完成企业信息，</div><div class="hero-title hero-title-blue">开启合规经营</div><div class="hero-subtitle">依法登记 · 诚信经营 ·<br>共建美好营商环境</div></div></section>
    <section class="card business-card"><div class="business-head"><div class="section-heading"><span class="head-bar"></span>以下是业务范围：</div><button type="button" class="contact-button" data-doc="contact">如有疑问可联系客服<img class="contact-chevron" src="${chevron}" alt=""></button></div>
    ${content.home.businessList.map(item => `<a class="business-row" href="#${routes[item.key]}"><img class="business-icon" src="/h5${escapeHtml(item.icon)}" alt=""><div class="business-copy"><div class="row-title">${escapeHtml(item.title)}</div><div class="row-description">${escapeHtml(item.description)}</div></div><span class="tag ${escapeHtml(item.tagClass)}">${escapeHtml(item.action)}</span><img class="row-chevron" src="${chevron}" alt=""></a>`).join('')}</section>
    <section class="card notice-card"><div class="card-heading"><img class="notice-icon" src="${imagePath}home/notice.png" alt="">通知</div><p class="para">${escapeHtml(content.home.noticeText)}</p></section>
    <section class="card warning-card"><div class="card-heading"><img class="warning-icon" src="${imagePath}home/warning.png" alt="">警示</div><p class="para warning-copy">${escapeHtml(content.home.warningText)}</p></section>
    <div class="footer"><a class="footer-link" href="#privacy" data-doc="privacy">《隐私政策》</a><span class="footer-sep"></span><a class="footer-link" href="#terms" data-doc="terms">《用户服务协议》</a></div></div>`
}

function field(definition, value = '') {
  const { key, label, type, maxlength, placeholder, required } = definition
  const isDate = type === 'date'
  const inputMode = type === 'digit' ? 'decimal' : type === 'number' ? 'numeric' : 'text'
  const marker = required ? (app.classList.contains('mp-report') ? '<span class="req">*</span>' : '') : ''
  const suffix = required && !marker ? ' <span class="required">*</span>' : ''
  return `<label class="field"><span class="field-label">${marker}${escapeHtml(label)}${suffix}</span><input class="field-input" name="${key}" type="${isDate ? 'date' : 'text'}" inputmode="${inputMode}"
    value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" ${maxlength ? `maxlength="${maxlength}"` : ''}
    ${isDate ? 'min="2020-01-01" max="2035-12-31"' : ''} ${required || isDate ? 'required' : ''}></label>`
}

function contract() {
  draft ??= { step: 0, form: { companyName: content.ACTIVE_PARTY_A_COMPANY, signDate: today() }, submissionId: submissionId() }
  if (draft.result) {
    app.innerHTML = `<div class="body success-body"><section class="section success-section" aria-labelledby="success-title"><h1 class="section-title" id="success-title">合同提交成功</h1><p class="muted">您的签约信息及签名已提交。</p><div class="success-number"><span>合同编号</span><strong>${escapeHtml(draft.result.contractNo)}</strong></div><button type="button" class="action primary" data-doc="contract">查看本次合同</button><div class="success-actions"><a class="action secondary" href="#home">返回首页</a><button type="button" id="new-contract" class="action secondary">签署新合同</button></div></section></div>`
    app.querySelector('#new-contract').onclick = () => { draft = null; contract() }
    return
  }
  const checks = `<div class="checks"><label class="check-row"><input class="native-checkbox" type="checkbox" name="related" ${draft.related ? 'checked' : ''} required><span class="check-label">我已阅读并同意以上合同全部条款</span></label><div class="check-row"><input class="native-checkbox" id="contract-consent" type="checkbox" name="service" ${draft.service ? 'checked' : ''} required><span class="check-label"><label for="contract-consent">我已阅读并同意</label>${policy}</span></div></div>`
  const summary = [['甲方', 'companyName'], ['乙方签约人', 'partyB'], ['联系电话', 'phone'], ['签订日期', 'signDate']].map(([label, key]) => `<div class="summary-row"><span class="summary-label">${label}</span><span class="summary-value">${escapeHtml(draft.form[key])}</span></div>`).join('')
  const panels = [
    `<section class="section"><div class="section-head"><h2 class="section-title">签约信息</h2><span class="section-hint">请填写真实信息</span></div><div class="field"><div class="field-label">甲方（服务提供方）</div><input class="field-input" name="companyName" aria-label="甲方（服务提供方）" value="${escapeHtml(content.ACTIVE_PARTY_A_COMPANY)}" readonly></div>${content.FORM_FIELDS.map(item => field(item, draft.form[item.key])).join('')}</section>`,
    `<section class="section"><div class="terms-box">${termsHtml()}</div>${checks}</section>`,
    `<section class="section"><div class="section-head"><h2 class="section-title">签约信息确认</h2><button class="text-button" type="button" data-doc="contract">查看完整合同</button></div><div class="signer-summary">${summary}</div></section><section class="section"><div class="section-head"><h2 class="section-title">签署确认</h2><span class="section-hint">完成后方可提交</span></div><button type="button" class="signature-entry" id="open-sign">${draft.signature ? `<img class="signature-preview" src="${draft.signature}" alt="乙方签名">` : '<span class="signature-prompt">点击进行手写签名</span>'}<span class="signature-caption">${draft.signature ? '点击可修改签名' : '请由签约人本人签署'}</span></button>${checks}</section>`,
  ]
  const labels = ['下一步，阅读协议', '下一步，签字确认', '确认签署并提交合同']
  const previousButton = '<button type="button" class="action secondary" id="previous">上一步</button>'
  app.innerHTML = draft.step === 3
    ? `<form class="body verification-body"><fieldset><div class="verify-card"><div class="field-label"><span class="required">*</span> 手机号码</div><input class="phone-input" aria-label="手机号码" value="${escapeHtml(draft.form.phone)}" readonly><div class="code-row"><input class="code-input" name="code" aria-label="短信验证码" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" placeholder="6位验证码" required><button type="button" id="send-code" class="send-button">获取验证码</button></div></div><div class="notice">验证码将发送至上方手机号，请留意查收。</div><div class="edit-hint">如需修改手机号，请返回合同信息页修改。</div>${errorMessage}<button class="next-button" type="submit" disabled>下一步</button></fieldset></form>`
    : `<div class="flow-header"><div class="flow-banner"><div class="steps">${steps.map((step, index) => `<div class="step ${index <= draft.step ? 'step-active' : ''}" ${index === draft.step ? 'aria-current="step"' : ''}><span class="step-track"></span><span class="step-label">${step}</span></div>`).join('')}</div></div></div><form><fieldset><div class="body">${panels[draft.step]}${errorMessage}</div><div class="footer">${draft.step ? previousButton : ''}<button class="action primary" type="submit">${labels[draft.step]}</button></div></fieldset></form>`
  if (draft.step === 2) app.querySelector('#open-sign').onclick = openSignature
  if (draft.step === 3) {
    app.querySelector('#send-code').onclick = event => submit(event.currentTarget, sendCode)
    updateSmsButton()
  }
  const previous = app.querySelector('#previous')
  if (previous) previous.onclick = () => { draft.step--; render() }
  const form = app.querySelector('form')
  form.oninput = event => {
    if (event.target.name === 'related' || event.target.name === 'service') draft[event.target.name] = event.target.checked
    if (draft.step === 3) updateSmsButton()
    else updateContractButton()
  }
  updateContractButton()
  form.onsubmit = event => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    submit(event.submitter, () => advanceContract(values))
  }
}

function updateContractButton() {
  if (draft?.step !== 2) return
  const button = app.querySelector('button[type="submit"]')
  if (!button) return
  button.disabled = busy || !draft.signature || !draft.related || !draft.service
  button.classList.toggle('primary-disabled', button.disabled)
}

async function advanceContract(values) {
  if (draft.step === 0) {
    const form = Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]))
    if (!content.PARTY_A_COMPANIES.includes(form.companyName)) throw new Error('请选择甲方公司')
    if (form.companyName !== content.ACTIVE_PARTY_A_COMPANY) throw new Error('该公司暂未开放合同提交，请选择武安市乘幸园区管理有限公司')
    if (!form.partyB || !form.address) throw new Error('请填写乙方签约人和户籍住址')
    if (!mobile.test(form.phone) || (form.phoneBackup && !mobile.test(form.phoneBackup))) throw new Error('请输入正确的联系电话')
    if (JSON.stringify(form) !== JSON.stringify(draft.form)) {
      draft = { step: 0, form, submissionId: submissionId() }
    }
  } else if (draft.step === 2) {
    if (!draft.signature) throw new Error('请先完成手写签名')
    if (!draft.related || !draft.service) throw new Error('请阅读并同意合同、用户服务协议和隐私政策')
    // 默认签名后进入验证码页；仅服务端显式关闭短信验证时直接提交。
    if (content.h5ContractSmsRequired === false) {
      await submitSignedContract()
      return
    }
  } else if (draft.step === 3) {
    if (!draft.challengeId) throw new Error('请先获取验证码')
    await submitSignedContract({ smsChallengeId: draft.challengeId, smsCode: values.code })
    return
  }
  draft.step++
  render()
}

async function submitSignedContract(verification = {}) {
  const current = draft
  try {
    current.result = await post('/api/contracts', { ...session, ...current.form, submissionId: current.submissionId,
      contractTitle: content.contractTitle, terms: content.TERMS,
      relatedAccepted: !!current.related, serviceAccepted: !!current.service,
      signatureBase64: current.signature.split(',')[1], ...verification })
  } catch (error) {
    if (error.data?.resetChallenge) {
      current.challengeId = ''
      const code = app.querySelector('input[name="code"]')
      if (code) code.value = ''
    }
    throw error
  }
  if (location.hash === '#contract') render()
}

async function sendCode() {
  const current = draft
  let result
  try {
    result = await post('/api/contracts/sms', { ...session, submissionId: current.submissionId, phone: current.form.phone })
  } catch (error) {
    if (error.data?.retryAfter > 0) current.resendAt = Date.now() + error.data.retryAfter * 1000
    throw error
  }
  current.challengeId = result.challengeId
  current.resendAt = Date.now() + result.retryAfter * 1000
  const code = app.querySelector('input[name="code"]')
  if (code) code.value = ''
}

function updateSmsButton() {
  clearTimeout(smsTimer)
  const button = app.querySelector('#send-code')
  if (!button) return
  app.querySelector('.next-button').disabled = busy || !draft.challengeId || !/^\d{6}$/.test(app.querySelector('[name="code"]').value)
  const seconds = Math.max(0, Math.ceil(((draft.resendAt || 0) - Date.now()) / 1000))
  button.disabled = busy || seconds > 0
  button.textContent = seconds ? `${seconds} 秒后重发` : '获取验证码'
  if (seconds) smsTimer = setTimeout(updateSmsButton, 1000)
}

function openSignature() {
  app.insertAdjacentHTML('beforeend', `<div class="sign-mask"><div class="sign-panel" role="dialog" aria-label="手工签名"><div class="sign-panel-head"><button type="button" class="sign-panel-act" data-cancel>取消</button><span class="sign-panel-title">手工签名</span><button type="button" id="clear-signature" class="sign-panel-act sign-panel-clear">清空</button></div><div class="sign-panel-body"><canvas class="sign-canvas" id="signature" aria-label="手写签名框"></canvas><span class="sign-tip" ${draft.signature ? 'hidden' : ''}>请在此区域手写签名</span></div><div class="sign-panel-foot"><button type="button" class="sign-btn sign-btn-ghost" data-cancel>取消</button><button type="button" class="sign-btn sign-btn-primary" id="confirm-sign">确认签名</button></div><p class="message" role="alert"></p></div></div>`)
  const panel = app.querySelector('.sign-mask')
  const canvas = panel.querySelector('#signature')
  // Fixed image coordinates preserve the original signature aspect ratio on resize.
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2)))
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * Math.min(devicePixelRatio, 2)))
  const ctx = canvas.getContext('2d')
  ctx.strokeStyle = '#172133'
  ctx.lineWidth = Math.max(2, canvas.height / 75)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  const existing = draft.signature
  let signed = existing
  if (existing) {
    const img = new Image()
    img.onload = () => {
      if (signed !== existing || pointer !== null || drew) return
      const ratio = Math.min(canvas.width / img.width, canvas.height / img.height)
      ctx.drawImage(img, 0, 0, img.width * ratio, img.height * ratio)
    }
    img.src = existing
  }
  let pointer = null
  let drew = false
  const point = event => {
    const bounds = canvas.getBoundingClientRect()
    return [(event.clientX - bounds.left) * canvas.width / bounds.width, (event.clientY - bounds.top) * canvas.height / bounds.height]
  }
  canvas.onpointerdown = event => {
    if (pointer !== null || event.button !== 0) return
    pointer = event.pointerId
    canvas.setPointerCapture(pointer)
    drew = false
    ctx.beginPath()
    ctx.moveTo(...point(event))
  }
  canvas.onpointermove = event => {
    if (pointer !== event.pointerId) return
    ctx.lineTo(...point(event))
    ctx.stroke()
    drew = true
  }
  const finish = event => {
    if (pointer !== event.pointerId) return
    pointer = null
    if (drew) {
      signed = canvas.toDataURL('image/png')
      panel.querySelector('.sign-tip').hidden = true
    }
  }
  canvas.onpointerup = canvas.onpointercancel = canvas.onlostpointercapture = finish
  app.querySelector('#clear-signature').onclick = () => {
    pointer = null
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    signed = ''
    panel.querySelector('.sign-tip').hidden = false
  }
  panel.querySelectorAll('[data-cancel]').forEach(button => { button.onclick = () => panel.remove() })
  panel.querySelector('#confirm-sign').onclick = () => {
    if (!signed) { panel.querySelector('.message').textContent = '请先手写签名'; return }
    if (signed !== draft.signature) {
      draft.signature = signed
      draft.submissionId = submissionId()
      draft.challengeId = ''
    }
    contract()
  }
}

function report() {
  if (reportSaved) {
    app.innerHTML = '<h1>企业信息提交成功</h1><div class="card"><a href="#home">返回服务首页</a> <button type="button" class="secondary" id="new-report">再次填报</button></div>'
    app.querySelector('#new-report').onclick = () => { reportSaved = false; reportAttempt = null; report() }
    return
  }
  const sections = content.SECTIONS.map(section => `<section class="section"><h2 class="section-title">${escapeHtml(section.title)}</h2><div class="card">${(section.radios || []).map(group =>
    `<div class="seg-group">${group.options.map(option => `<label class="seg-item"><input type="radio" name="${group.key}" value="${escapeHtml(option)}"><span class="seg-text">${escapeHtml(option)}</span></label>`).join('')}</div>`).join('')}${section.fields.map(item => field(item)).join('')}</div></section>`).join('')
  const tips = content.TIPS.map(item => `<div class="tips-item"><span class="tips-dot">•</span><div class="tips-body"><span class="tips-text">${escapeHtml(item.text)}</span>${item.subs ? `<div class="tip-subs">${item.subs.map(sub => `<div class="tip-sub">${escapeHtml(sub)}</div>`).join('')}</div>` : ''}</div></div>`).join('')
  app.innerHTML = `<form><fieldset><div class="body"><div class="account-tip">当前用户账号（设备号）：${escapeHtml(session.deviceId)}</div>${sections}<section class="tips"><div class="tips-head"><img class="tips-icon" src="${imagePath}home/notice.png" alt=""><span class="tips-title">申报提醒</span></div>${tips}</section><div class="agree"><input class="checkbox" id="report-consent" type="checkbox" required><span class="agree-label"><label for="report-consent">我已阅读并同意</label>${policy}</span></div>${errorMessage}</div><div class="footer"><div class="footer-tip"></div><button class="btn btn-off" type="submit">提交</button></div></fieldset></form>`
  const form = app.querySelector('form')
  const update = () => {
    const missing = [...form.querySelectorAll('input[required]:not([type=checkbox])')].filter(input => !input.value.trim()).length
    const agreed = form.querySelector('#report-consent').checked
    form.querySelector('.footer-tip').textContent = missing ? `还需填写 ${missing} 项必填信息` : agreed ? '' : '请勾选同意《用户服务协议》和《隐私政策》'
    form.querySelector('.btn').classList.toggle('btn-on', !missing && agreed)
  }
  form.oninput = update
  update()
  form.onsubmit = event => {
    event.preventDefault()
    const values = Object.fromEntries(new FormData(event.currentTarget))
    const key = JSON.stringify(values)
    reportAttempt = reportAttempt?.key === key ? reportAttempt : { key, id: submissionId() }
    submit(event.submitter, async () => {
      await post('/api/reports', { ...session, ...values, agreed: true, submissionId: reportAttempt.id })
      reportSaved = true
      if (location.hash === '#report') render()
    })
  }
}

function products() {
  const columns = [['region', '产地'], ['name', '商品'], ['description', '介绍'], ['photo', '图片'], ['specification', '规格'], ['price', '参考价']]
  app.innerHTML = `<div class="content"><div class="product-table" role="table" aria-label="地方特产"><div class="table-row table-header" role="row">${columns.map(([key, label]) => `<div class="cell ${key}" role="columnheader">${label}</div>`).join('')}</div>${content.products.map(product => `<div class="table-row" role="row">${columns.map(([key]) => `<div class="cell ${key}" role="cell">${key === 'photo' ? `<button type="button" class="product-photo" data-doc="${escapeHtml(product.id)}"><img class="product-image" src="/h5${escapeHtml(product.image)}" alt="${escapeHtml(product.name.replace(/\n/g, ''))}"></button>` : `${key === 'price' ? '¥' : ''}${escapeHtml(product[key])}`}</div>`).join('')}</div>`).join('')}</div><p class="display-note">图片仅供参考，价格为展示拟定价。如若需要具体信息请联系13123005176咨询。</p><p class="photo-credit">图片来源：微观峰峰、特色谷、Pixabay</p></div>`
}

function showDocument(key) {
  const product = content.products.find(item => item.id === key)
  if (key === 'contact' || product) {
    document.querySelector('#document-title').textContent = product ? product.name.replace(/\n/g, '') : '联系客服'
    document.querySelector('#document-content').innerHTML = product
      ? `<img class="large-photo" src="/h5${escapeHtml(product.image)}" alt="${escapeHtml(product.name)}">`
      : '<p>请在微信小程序首页点击「如有疑问可联系客服」，联系微信客服。</p>'
    dialog.showModal()
    return
  }
  const record = key === 'contract' ? null : content.DOCS[key]
  if (!record && key !== 'contract') return
  document.querySelector('#document-title').textContent = record?.title || content.contractTitle
  document.querySelector('#document-content').innerHTML = record
    ? `<div class="mp-doc"><div class="body"><article class="card"><div class="doc-title">${escapeHtml(record.title)}</div>${record.blocks.map((block, index) => `<div class="${block.t === 'h' ? `sec-title ${index === 0 ? 'is-first' : ''}` : 'para'}">${escapeHtml(block.text)}</div>`).join('')}</article></div></div>`
    : `<div class="mp-agreement"><div class="contract-document"><div class="document-title">${escapeHtml(content.contractTitle)}</div><div class="document-parties"><div>甲方：${escapeHtml(draft.form.companyName)}</div><div>乙方签约人：${escapeHtml(draft.form.partyB)}</div><div>联系电话：${escapeHtml(draft.form.phone)}</div>${draft.form.phoneBackup ? `<div>备用联系电话：${escapeHtml(draft.form.phoneBackup)}</div>` : ''}<div>户籍住址：${escapeHtml(draft.form.address)}</div><div>签订日期：${escapeHtml(draft.form.signDate)}</div></div>${termsHtml()}<div class="signature-cols"><div class="signature-col"><p>甲方盖章</p><img class="seal-img" src="${imagePath}seal.png" alt="甲方印章"></div><div class="signature-col"><p>乙方签名</p>${draft.signature ? `<img class="document-signature" src="${escapeHtml(draft.signature)}" alt="乙方手写签名">` : '<p class="muted">待本人签署</p>'}</div></div></div></div>`
  dialog.showModal()
}

async function shareHome() {
  const url = new URL('/h5/', location.origin).href
  const inWeChat = /MicroMessenger/i.test(navigator.userAgent)
  if (!inWeChat && navigator.share) {
    try {
      await navigator.share({ title: content.companyName, url })
      return
    } catch (error) {
      if (error.name === 'AbortError') return
    }
  }

  document.querySelector('#document-title').textContent = '分享给微信好友'
  const body = document.querySelector('#document-content')
  body.innerHTML = `<div class="share-panel"><p>${inWeChat ? '点微信右上角「···」，选择「转发给朋友」或「分享到朋友圈」。' : '复制下方链接，打开微信并粘贴到好友或群聊。'}</p><input class="share-link" aria-label="分享链接" readonly value="${escapeHtml(url)}"><button type="button" class="share-copy">复制链接</button><p class="share-status" role="status"></p></div>`
  const input = body.querySelector('.share-link')
  input.onclick = () => input.select()
  body.querySelector('.share-copy').onclick = async () => {
    const status = body.querySelector('.share-status')
    try {
      await navigator.clipboard.writeText(url)
      status.textContent = '已复制，可以去微信粘贴。'
    } catch {
      input.focus()
      input.select()
      status.textContent = '链接已选中，请复制后到微信粘贴。'
    }
  }
  dialog.showModal()
}

function render() {
  clearTimeout(smsTimer)
  const route = location.hash.slice(1)
  const page = route === 'contract' ? draft?.step === 3 && !draft.result ? 'phone-verify' : 'agreement' : route === 'report' ? 'report' : route === 'products' ? 'specialty' : 'index'
  app.className = `mp-${page}`
  const nav = document.querySelector('#navigation')
  nav.className = `navigation nav-${page}`
  const title = { agreement: draft?.result ? '签署结果' : content.contractTitle, 'phone-verify': '手机号验证', report: '企业信息填报', specialty: '地方特产' }[page]
  nav.innerHTML = page === 'index'
    ? `<img class="nav-logo" src="${imagePath}logo.png" alt=""><span class="nav-company">${escapeHtml(content.companyName.replace(/^武安市/, ''))}</span><button type="button" class="nav-share">分享</button>`
    : `<a class="nav-return" href="#home" aria-label="返回"><img src="${imagePath}home/chevron.png" alt=""></a><span>${escapeHtml(title)}</span>`
  if (page === 'phone-verify') nav.querySelector('a').onclick = event => {
    event.preventDefault()
    if (!busy) { draft.step = 2; render() }
  }
  if (page === 'index') nav.querySelector('.nav-share').onclick = shareHome
  if (route === 'contract') contract()
  else if (route === 'report') report()
  else if (route === 'products') products()
  else home()
  window.scrollTo(0, 0)
}

document.querySelector('#close-document').onclick = () => dialog.close()
app.addEventListener('click', event => {
  const trigger = event.target.closest('[data-doc]')
  if (!trigger) return
  event.preventDefault()
  showDocument(trigger.dataset.doc)
})

async function start() {
  try {
    const [configuration, identity] = await Promise.all([
      fetch('/h5/content').then(async response => {
        const configuration = await response.json()
        if (!response.ok || !configuration.home) throw Error('页面加载失败，请稍后重试')
        return configuration
      }),
      post('/h5/session', {}),
    ])
    content = configuration
    session = identity
    document.title = content.companyShort
    window.addEventListener('hashchange', render)
    render()
  } catch (error) {
    app.innerHTML = `<p role="alert">${escapeHtml(error.message)}</p><button type="button" id="retry">重新加载</button>`
    app.querySelector('#retry').onclick = start
  }
}

start()
