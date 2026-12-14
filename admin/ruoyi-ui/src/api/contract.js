import request from '@/utils/request'

export function downloadContractPdf(id) {
  return request({ url: `/api/admin/contracts/${id}/pdf`, method: 'get', responseType: 'blob', timeout: 60000 })
}

export function listContracts(params) {
  return request({ url: '/api/admin/contracts', method: 'get', params })
}

export function getContract(id) {
  return request({ url: `/api/admin/contracts/${id}`, method: 'get' })
}

export function getContractSignature(id) {
  return request({ url: `/api/admin/contracts/${id}/signature`, method: 'get', responseType: 'blob' })
}
