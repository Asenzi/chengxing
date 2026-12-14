<template>
  <div class="app-container">
    <el-form :inline="true" :model="queryParams" size="small">
      <el-form-item label="小程序">
        <el-select v-model="queryParams.appId" placeholder="全部小程序" clearable filterable @change="handleQuery">
          <el-option v-for="item in miniPrograms" :key="item.appId" :label="miniProgramLabel(item)" :value="item.appId" />
        </el-select>
      </el-form-item>
      <el-form-item label="搜索">
        <el-input v-model="queryParams.keyword" placeholder="设备号或公司名称" clearable @keyup.enter.native="handleQuery" />
      </el-form-item>
      <el-form-item label="状态">
        <el-select v-model="queryParams.status" placeholder="全部状态" clearable>
          <el-option label="正常" value="active" />
          <el-option label="已停用" value="disabled" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" icon="el-icon-search" @click="handleQuery">搜索</el-button>
        <el-button icon="el-icon-refresh" @click="resetQuery">重置</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="devices" border>
      <el-table-column label="序号" type="index" width="70" align="center" />
      <el-table-column label="公司名称" prop="companyName" min-width="200" show-overflow-tooltip />
      <el-table-column label="设备号" prop="deviceId" min-width="260" show-overflow-tooltip />
      <el-table-column label="状态" prop="status" width="110" align="center">
        <template slot-scope="scope">
          <el-tag :type="scope.row.status === 'active' ? 'success' : 'info'">{{ scope.row.status === 'active' ? '正常' : '已停用' }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="初始化时间" prop="createdAt" min-width="190" />
      <el-table-column label="最近活跃" prop="lastSeenAt" min-width="190" />
      <el-table-column label="操作" width="120" align="center" fixed="right">
        <template slot-scope="scope">
          <el-button type="text" size="mini" @click="toggleStatus(scope.row)">{{ scope.row.status === 'active' ? '停用' : '启用' }}</el-button>
        </template>
      </el-table-column>
    </el-table>

    <pagination v-show="total > 0" :total="total" :page.sync="queryParams.pageNum" :limit.sync="queryParams.pageSize" @pagination="getList" />
  </div>
</template>

<script>
import { listDevices, listMiniPrograms, updateDeviceStatus } from '@/api/device'

export default {
  name: 'DeviceManagement',
  data() {
    return {
      loading: false,
      devices: [],
      miniPrograms: [],
      total: 0,
      queryParams: { pageNum: 1, pageSize: 10, appId: '', keyword: '', status: '' }
    }
  },
  created() {
    this.getMiniPrograms()
    this.getList()
  },
  methods: {
    miniProgramLabel(item) {
      return `${item.companyName}（${item.appId}）`
    },
    getMiniPrograms() {
      listMiniPrograms().then(response => { this.miniPrograms = response.data || [] })
    },
    getList() {
      this.loading = true
      listDevices(this.queryParams).then(response => {
        this.devices = response.data.rows || []
        this.total = response.data.total || 0
      }).finally(() => { this.loading = false })
    },
    handleQuery() {
      this.queryParams.pageNum = 1
      this.getList()
    },
    resetQuery() {
      this.queryParams.keyword = ''
      this.queryParams.status = ''
      this.queryParams.appId = ''
      this.handleQuery()
    },
    toggleStatus(row) {
      const status = row.status === 'active' ? 'disabled' : 'active'
      const action = status === 'disabled' ? '停用' : '启用'
      this.$confirm(`确认${action}设备 ${row.deviceId}？`, '提示', { type: 'warning' }).then(() => {
        return updateDeviceStatus(row.deviceId, status)
      }).then(() => {
        this.$modal.msgSuccess(`${action}成功`)
        this.getList()
      }).catch(() => {})
    }
  }
}
</script>
