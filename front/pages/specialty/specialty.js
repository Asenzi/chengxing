const { getNavLayout } = require('../../utils/util.js')

Page({
  data: {
    navTotal: 88,
    products: require('../../shared/specialty.js'),
  },

  onLoad() {
    this.setData({ navTotal: getNavLayout().navTotal })
  },

  onPreviewImage(e) {
    const product = this.data.products.find(item => item.id === e.currentTarget.dataset.id)
    if (!product) return
    wx.getImageInfo({
      src: product.image,
      success: ({ path }) => wx.previewImage({ current: path, urls: [path] }),
      fail: () => wx.showToast({ title: '图片加载失败，请重试', icon: 'none' }),
    })
  },
})
