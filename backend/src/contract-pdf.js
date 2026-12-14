const PDFDocument = require('pdfkit')
const path = require('node:path')

// Render only the stored snapshot, so later template edits cannot alter signed terms.
module.exports = function createContractPdf(contract, signaturePath) {
  return new Promise((resolve, reject) => {
    const font = path.join(__dirname, '../assets/fonts/contract-cjk.ttf')
    const doc = new PDFDocument({ size: 'A4', margin: 52, bufferPages: true, font })
    const chunks = []
    doc.on('data', chunk => chunks.push(chunk))
    doc.on('error', reject)
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    try {
      const snapshot = JSON.parse(contract.contract_snapshot)
      const date = String(snapshot.signDate || contract.sign_date || contract.signed_at || '').slice(0, 10)
      const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
      const signDate = dateParts ? `${dateParts[1]}年${Number(dateParts[2])}月${Number(dateParts[3])}日` : date
      // Explicit CJK wrapping also keeps long unbroken clauses within A4 margins.
      const write = (text, size = 11, align = 'left') => {
        doc.fontSize(size)
        const width = doc.page.width - 104
        const lineHeight = size * 1.9
        let line = ''
        let lineWidth = 0
        const widths = new Map()
        const flush = () => {
          if (doc.y + lineHeight > doc.page.height - 62) doc.addPage()
          const y = doc.y
          doc.text(line, 52, y, { width, align, lineBreak: false })
          doc.y = y + lineHeight
          line = ''
          lineWidth = 0
        }
        for (const char of String(text)) {
          if (char === '\n') { flush(); continue }
          if (!widths.has(char)) widths.set(char, doc.widthOfString(char))
          const charWidth = widths.get(char)
          if (line && lineWidth + charWidth > width) flush()
          line += char
          lineWidth += charWidth
        }
        if (line) flush()
      }
      doc.info.Title = snapshot.contractTitle || '合同'
      write(snapshot.contractTitle || '合同', 19, 'center')
      doc.y += 12
      write(`合同编号：${contract.contract_no}`, 10)
      const fields = [
        ['公司名称', snapshot.companyName || contract.company_name],
        ['签约账号（设备号）', contract.device_id], ['乙方签约人', snapshot.partyB],
        ['联系电话', snapshot.phone], ['备用电话', snapshot.phoneBackup || '未填写'],
        ['户籍住所', snapshot.address], ['签订日期', signDate]
      ]
      fields.forEach(([label, value]) => write(`${label}：${value || ''}`, 10))
      doc.y += 12
      snapshot.terms.forEach(term => {
        write(`${term.head || ''}${term.text}`)
        doc.y += 10
      })
      // Keep both parties' signing areas together, preserving each image's aspect ratio.
      if (doc.y + 210 > doc.page.height - 62) doc.addPage()
      const signingY = doc.y + 8
      const partyBX = 315
      doc.fontSize(11).text('甲方盖章：', 52, signingY, { lineBreak: false })
      doc.text('乙方签名：', partyBX, signingY, { lineBreak: false })
      doc.image(path.join(__dirname, '../assets/seal.png'), 52, signingY + 28, { fit: [130, 130] })
      doc.image(signaturePath, partyBX, signingY + 28, { fit: [225, 130] })
      doc.fontSize(10).text(`签订日期：${signDate}`, partyBX, signingY + 173, { lineBreak: false })
      const range = doc.bufferedPageRange()
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(i)
        // The footer lies below the body margin. Allow drawing there without
        // PDFKit automatically creating a new page for each page number.
        const bottomMargin = doc.page.margins.bottom
        doc.page.margins.bottom = 0
        try {
          doc.fontSize(9).fillColor('#666666').text(`${i + 1} / ${range.count}`, 52, doc.page.height - 38, {
            width: doc.page.width - 104, align: 'center', lineBreak: false
          })
        } finally {
          doc.page.margins.bottom = bottomMargin
        }
      }
      doc.end()
    } catch (error) { doc.destroy(); reject(error) }
  })
}
