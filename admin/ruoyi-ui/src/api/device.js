import request from '@/utils/request'

export function listDevices(params) {
  return request({ url: '/api/admin/devices', method: 'get', params })
}

export function listMiniPrograms() {
  return request({ url: '/api/admin/apps', method: 'get' })
}

export function updateDeviceStatus(deviceId, status) {
  return request({
    url: `/api/admin/devices/${encodeURIComponent(deviceId)}/status`,
    method: 'patch',
    data: { status }
  })
}
