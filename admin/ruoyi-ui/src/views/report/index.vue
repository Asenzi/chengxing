<template>
  <div class="app-container">
    <el-form :inline="true" :model="queryParams" size="small">
      <el-form-item label="小程序">
        <el-select v-model="queryParams.appId" placeholder="全部小程序" clearable filterable @change="handleQuery">
          <el-option v-for="item in miniPrograms" :key="item.appId" :label="item.companyName" :value="item.appId" />
        </el-select>
      </el-form-item>
      <el-form-item label="搜索">
        <el-input v-model="queryParams.keyword" placeholder="账号、企业名称、负责人或电话" clearable @keyup.enter.native="handleQuery" />
      </el-form-item>
      <el-form-item>
        <el-button type="primary" icon="el-icon-search" @click="handleQuery">搜索</el-button>
        <el-button icon="el-icon-refresh" @click="resetQuery">重置</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="reports" border>
      <el-table-column label="用户账号（设备号）" prop="deviceId" min-width="220" show-overflow-tooltip />
      <el-table-column label="企业名称" prop="enterpriseName" min-width="220" show-overflow-tooltip />
      <el-table-column label="企业负责人" prop="owner" width="130" />
      <el-table-column label="联系电话" prop="phone" width="140" />
      <el-table-column label="提交时间" prop="submittedAt" min-width="190" />
      <el-table-column label="状态" width="100" align="center">
        <template slot-scope="scope"><el-tag type="success">{{ scope.row.status === 'submitted' ? '已提交' : scope.row.status }}</el-tag></template>
      </el-table-column>
      <el-table-column label="操作" width="100" align="center" fixed="right">
        <template slot-scope="scope"><el-button type="text" size="mini" @click="openDetail(scope.row)">查看详情</el-button></template>
      </el-table-column>
    </el-table>

    <pagination v-show="total > 0" :total="total" :page.sync="queryParams.pageNum" :limit.sync="queryParams.pageSize" @pagination="getList" />

    <el-dialog title="企业信息填报详情" :visible.sync="detailVisible" width="760px">
      <div v-if="detail" v-loading="detailLoading">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="用户账号（设备号）">{{ detail.deviceId }}</el-descriptions-item>
          <el-descriptions-item label="提交时间">{{ detail.submittedAt }}</el-descriptions-item>
          <el-descriptions-item label="企业名称">{{ detail.reportSnapshot.companyName }}</el-descriptions-item>
          <el-descriptions-item label="企业负责人">{{ detail.reportSnapshot.owner }}</el-descriptions-item>
          <el-descriptions-item label="负责人联系电话">{{ detail.reportSnapshot.phone }}</el-descriptions-item>
          <el-descriptions-item label="办公或户籍地址" :span="2">{{ detail.reportSnapshot.address }}</el-descriptions-item>
          <el-descriptions-item label="电商类型">{{ detail.reportSnapshot.shopType || '未填写' }}</el-descriptions-item>
          <el-descriptions-item label="网店网址">{{ detail.reportSnapshot.shopUrl || '未填写' }}</el-descriptions-item>
          <el-descriptions-item label="月销售金额">{{ detail.reportSnapshot.monthSales || '未填写' }}</el-descriptions-item>
          <el-descriptions-item label="推广类型">{{ detail.reportSnapshot.promoType || '未填写' }}</el-descriptions-item>
          <el-descriptions-item label="蓝V及账号名">{{ detail.reportSnapshot.blueV || '未填写' }}</el-descriptions-item>
          <el-descriptions-item label="粉丝量">{{ detail.reportSnapshot.fans || '未填写' }}</el-descriptions-item>
          <el-descriptions-item label="税务状态">{{ detail.reportSnapshot.taxStatus || '未选择' }}</el-descriptions-item>
        </el-descriptions>
      </div>
      <span slot="footer"><el-button @click="detailVisible = false">关闭</el-button></span>
    </el-dialog>
  </div>
</template>

<script>
import { listMiniPrograms } from '@/api/device'
import { listEnterpriseReports, getEnterpriseReport } from '@/api/report'

export default {
  name: 'EnterpriseReportManagement',
  data() {
    return {
      loading: false,
      detailLoading: false,
      detailVisible: false,
      reports: [],
      miniPrograms: [],
      detail: null,
      total: 0,
      queryParams: { pageNum: 1, pageSize: 10, appId: '', keyword: '' }
    }
  },
  created() {
    listMiniPrograms().then(response => { this.miniPrograms = response.data || [] })
    this.getList()
  },
  methods: {
    getList() {
      this.loading = true
      listEnterpriseReports(this.queryParams).then(response => {
        this.reports = response.data.rows || []
        this.total = response.data.total || 0
      }).finally(() => { this.loading = false })
    },
    handleQuery() {
      this.queryParams.pageNum = 1
      this.getList()
    },
    resetQuery() {
      this.queryParams.appId = ''
      this.queryParams.keyword = ''
      this.handleQuery()
    },
    openDetail(row) {
      this.detailVisible = true
      this.detailLoading = true
      this.detail = null
      getEnterpriseReport(row.id).then(response => { this.detail = response.data })
        .catch(() => this.$modal.msgError('企业信息加载失败'))
        .finally(() => { this.detailLoading = false })
    }
  }
}
</script>
