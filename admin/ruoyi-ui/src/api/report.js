import request from '@/utils/request'

export function listEnterpriseReports(params) {
  return request({ url: '/api/admin/reports', method: 'get', params })
}

export function getEnterpriseReport(id) {
  return request({ url: `/api/admin/reports/${id}`, method: 'get' })
}
