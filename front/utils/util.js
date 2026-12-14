const formatTime = date => {
  const year = date.getFullYear()
  const month = date.getMonth() + 1
  const day = date.getDate()
  const hour = date.getHours()
  const minute = date.getMinutes()
  const second = date.getSeconds()

  return `${[year, month, day].map(formatNumber).join('/')} ${[hour, minute, second].map(formatNumber).join(':')}`
}

const formatNumber = n => {
  n = n.toString()
  return n[1] ? n : `0${n}`
}

/**
 * 自定义导航栏布局参数
 * 状态栏高度 + 导航栏高度（胶囊按钮高度 + 上下间隙），并预留右侧胶囊按钮宽度
 */
const getNavLayout = () => {
  const win = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
  const menu = wx.getMenuButtonBoundingClientRect ? wx.getMenuButtonBoundingClientRect() : null

  const statusBarHeight = (win && win.statusBarHeight) || 20
  const navBarHeight = menu && menu.height
    ? (menu.top - statusBarHeight) * 2 + menu.height
    : 44
  // 胶囊左侧到屏幕右边的宽度，额外 +8 作为标题与胶囊的间距
  const capsuleWidth = menu && menu.left
    ? Math.ceil(((win && win.windowWidth) || win.screenWidth || 375) - menu.left) + 8
    : 96

  return {
    statusBarHeight,
    navBarHeight,
    navTotal: statusBarHeight + navBarHeight,
    capsuleWidth,
  }
}

/**
 * 日期格式化 YYYY-MM-DD（用于 picker / 表单默认值）
 */
const formatDate = date => {
  const d = date || new Date()
  return `${d.getFullYear()}-${formatNumber(d.getMonth() + 1)}-${formatNumber(d.getDate())}`
}

module.exports = {
  formatTime,
  formatDate,
  getNavLayout,
}
