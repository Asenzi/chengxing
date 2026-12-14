function initializeContractActivity(db) {
  db.transaction(() => {
    const columns = new Set(db.pragma('table_info(contracts)').map(column => column.name))
    for (const column of ['viewed_at', 'downloaded_at']) {
      if (!columns.has(column)) db.exec(`ALTER TABLE contracts ADD COLUMN ${column} TEXT`)
    }
    // NULL is unknown for legacy rows. An empty string means no recorded action on a new row.
    db.exec(`CREATE TRIGGER IF NOT EXISTS contracts_initialize_activity AFTER INSERT ON contracts
      BEGIN UPDATE contracts SET viewed_at = '', downloaded_at = '' WHERE id = NEW.id; END`)
  }).immediate()
  const updates = {
    view: db.prepare("UPDATE contracts SET viewed_at = ? WHERE id = ? AND COALESCE(viewed_at, '') = ''"),
    download: db.prepare("UPDATE contracts SET downloaded_at = ? WHERE id = ? AND COALESCE(downloaded_at, '') = ''"),
  }
  return (res, action, id) => {
    res.set('Cache-Control', 'no-store')
    res.once('finish', () => {
      if (res.req.method !== 'GET' || res.statusCode !== 200) return
      try { updates[action].run(new Date().toISOString(), id) } catch (error) {
        console.error('Contract activity could not be recorded', error)
      }
    })
  }
}

function addContractActivityFilters(query, where, params) {
  for (const [key, column] of [['viewStatus', 'viewed_at'], ['downloadStatus', 'downloaded_at']]) {
    if (query[key] === 'done') where.push(`${column} > ''`)
    else if (query[key] === 'pending') where.push(`${column} = ''`)
    else if (query[key] === 'unknown') where.push(`${column} IS NULL`)
    else if (query[key]) return '无效的处理状态'
  }
  const { startDate, endDate } = query
  if (!startDate && !endDate) return
  const dateAtMidnight = value => {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN
    const date = Date.parse(value + 'T00:00:00Z')
    return Number.isFinite(date) && new Date(date).toISOString().slice(0, 10) === value ? date - 8 * 3600000 : NaN
  }
  const start = dateAtMidnight(startDate)
  const end = dateAtMidnight(endDate)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return '请选择有效的提交日期范围'
  where.push('created_at >= ? AND created_at < ?')
  params.push(new Date(start).toISOString(), new Date(end + 86400000).toISOString())
}

module.exports = { initializeContractActivity, addContractActivityFilters }
