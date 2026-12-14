const { createSmsSender } = require('../src/contract-sms')

const sender = createSmsSender()
const { missing, invalid } = sender.configuration()
if (missing.length || invalid.length) {
  if (missing.length) console.error(`未填写：${missing.join(', ')}`)
  if (invalid.length) console.error(`格式有误：${invalid.join(', ')}`)
  process.exitCode = 1
} else {
  console.log(`${sender.name} 短信配置字段齐全。请通过测试手机号验证实际送达。`)
}
