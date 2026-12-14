// 协议页面路径
const AGREEMENT_PAGE = '/pages/agreement/agreement'
// 企业信息填报页面路径
const REPORT_PAGE = '/pages/report/report'
module.exports = {
  noticeText: '各入驻企业须依法经营，营业执照注册后请及时开通税务。0310 开头的座机来电可能是政府部门的业务联系。如有疑虑，请联系我司核实，谨防诈骗。企业注册后，请每两个月填报一次企业信息。感谢大家配合，期待长期合作。祝各位经营顺利、财源广进！如需帮助，请随时联系我们。',
  warningText: '严禁买卖营业执照，以及利用营业执照从事洗钱、电信网络诈骗等违法犯罪活动。一经发现，将依法严肃处理；构成犯罪的，将依法追究刑事责任，承担相应刑事处罚。',
  // 业务范围：title 为条目名称，action 为右侧标签，url 为跳转页面（无则提示开发中）
  businessList: [
    {
      key: 'register',
      title: '企业注册（地址租赁及代办）协议',
      description: '办理企业注册、地址租赁及相关代办服务',
      icon: '/images/home/register.png',
      action: '填报',
      tagClass: 'tag-green',
      url: `${AGREEMENT_PAGE}?from=register`,
    },
    {
      key: 'report',
      title: '企业信息填报（注册完成后及时填报）',
      description: '按要求填写企业基本信息并定期更新',
      icon: '/images/home/report.png',
      action: '填报',
      tagClass: 'tag-green',
      url: REPORT_PAGE,
    },
    {
      key: 'supply',
      title: '地方特产与供应链',
      description: '特色产品展示与供应链合作',
      icon: '/images/home/supply.png',
      action: '产品',
      tagClass: 'tag-blue',
      url: '/pages/specialty/specialty',
    },
  ],
}
