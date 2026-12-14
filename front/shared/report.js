// 表单分组：每组一张卡片；radios 在前、fields 在后（与原稿纵向顺序一致）
const SECTIONS = [
  {
    key: 'basic',
    title: '企业信息',
    fields: [
      { key: 'companyName', label: '企业名称', required: true, placeholder: '请输入企业名称', maxlength: 40 },
      { key: 'owner', label: '企业负责人', required: true, placeholder: '请输入负责人姓名', maxlength: 20 },
      {
        key: 'phone',
        label: '负责人联系电话',
        required: true,
        placeholder: '请输入手机号',
        type: 'number',
        maxlength: 11,
        rule: 'phone',
      },
      { key: 'address', label: '(实际办公或者户籍)地址', required: true, placeholder: '请输入地址', maxlength: 80 },
    ],
  },
  {
    key: 'business',
    title: '经营信息',
    radios: [{ key: 'shopType', options: ['国内电商', '跨境电商'] }],
    fields: [
      { key: 'shopUrl', label: '网店网址链接（网店填）', placeholder: '网店填写', maxlength: 100 },
      { key: 'monthSales', label: '月销售金额(网店填)', placeholder: '请输入金额', type: 'digit', maxlength: 12 },
    ],
  },
  {
    key: 'promo',
    title: '推广信息',
    radios: [{ key: 'promoType', options: ['国内短视频推广', '跨境短视频推广'] }],
    fields: [
      { key: 'blueV', label: '蓝V及账号名(推广填)', placeholder: '推广填写，网店无需填写', maxlength: 60 },
      { key: 'fans', label: '粉丝量', placeholder: '请输入数量', type: 'number', maxlength: 10 },
    ],
  },
  {
    key: 'tax',
    title: '税务信息',
    radios: [{ key: 'taxStatus', options: ['税务已申报', '税务未申报'] }],
    fields: [],
  },
]

// 申报提醒（原文案，仅拆成分行/分块）
const TIPS = [
  { text: '注册后需每 2 个月填报一次' },
  { text: '每年 6 月 30 日前申报工商年报' },
  {
    text: '个体工商户税务季度申报：',
    subs: ['1 季度：4 月 15 日前', '2 季度：7 月 15 日前', '3 季度：10 月 15 日前', '4 季度：次年 1 月 15 日前'],
  },
  { text: '个体工商户税务年度申报：', subs: ['1 月 1 日 — 3 月 31 日前'] },
]

module.exports = { SECTIONS, TIPS }
