<template>
  <div class="app-container">
    <el-form :inline="true" :model="queryParams" size="small">
      <el-form-item label="小程序">
        <el-select v-model="queryParams.appId" placeholder="全部小程序" clearable filterable @change="handleQuery">
          <el-option v-for="item in miniPrograms" :key="item.appId" :label="miniProgramLabel(item)" :value="item.appId" />
        </el-select>
      </el-form-item>
      <el-form-item label="搜索">
        <el-input v-model="queryParams.keyword" placeholder="合同号、公司、签约人或电话" clearable @keyup.enter.native="handleQuery" />
      </el-form-item>
      <el-form-item label="提交日期">
        <el-date-picker v-model="dateRange" type="daterange" value-format="yyyy-MM-dd" range-separator="至" start-placeholder="开始日期" end-placeholder="结束日期" @change="handleQuery" />
      </el-form-item>
      <el-form-item v-for="filter in activityFilters" :key="filter.key" :label="filter.label">
        <el-select v-model="queryParams[filter.key]" clearable placeholder="全部" style="width: 120px" @change="handleQuery">
          <el-option value="done" :label="'已' + filter.label" />
          <el-option value="pending" :label="'未' + filter.label" />
          <el-option value="unknown" label="未记录" />
        </el-select>
      </el-form-item>
      <el-form-item>
        <el-button type="primary" icon="el-icon-search" @click="handleQuery">搜索</el-button>
        <el-button icon="el-icon-refresh" @click="resetQuery">重置</el-button>
      </el-form-item>
    </el-form>

    <el-table v-loading="loading" :data="contracts" border>
      <el-table-column label="公司名称" prop="companyName" min-width="210" show-overflow-tooltip />
      <el-table-column label="乙方签约人" prop="partyB" min-width="120" show-overflow-tooltip />
      <el-table-column label="联系电话" prop="phone" width="130" />
      <el-table-column label="签订日期" prop="signDate" width="120" />
      <el-table-column v-for="filter in activityFilters" :key="filter.key" :label="filter.label" width="95" align="center">
        <template slot-scope="scope">
          <el-tag size="small" :type="scope.row[filter.timestamp] ? 'success' : 'info'" :title="scope.row[filter.timestamp] ? formatTime(scope.row[filter.timestamp]) : ''">
            {{ scope.row[filter.timestamp] ? '已' + filter.label : scope.row[filter.timestamp] === '' ? '未' + filter.label : '未记录' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="170" align="center" fixed="right">
        <template slot-scope="scope">
          <el-button type="text" size="mini" @click="openDetail(scope.row)">查看合同</el-button>
          <el-button type="text" size="mini" icon="el-icon-download" :loading="downloadingIds.includes(scope.row.id)" @click="downloadPdf(scope.row)">下载</el-button>
        </template>
      </el-table-column>
    </el-table>

    <pagination v-show="total > 0" :total="total" :page.sync="queryParams.pageNum" :limit.sync="queryParams.pageSize" @pagination="getList" />

    <el-dialog title="合同详情" :visible.sync="detailVisible" width="760px" @closed="clearSignatureUrl">
      <div v-if="detail" v-loading="detailLoading" class="contract-detail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item label="合同编号">{{ detail.contractNo }}</el-descriptions-item>
          <el-descriptions-item label="公司名称">{{ detail.companyName }}</el-descriptions-item>
          <el-descriptions-item label="签约账号（设备号）">{{ detail.deviceId }}</el-descriptions-item>
          <el-descriptions-item label="乙方签约人">{{ detail.contractSnapshot.partyB }}</el-descriptions-item>
          <el-descriptions-item label="联系电话">{{ detail.contractSnapshot.phone }}</el-descriptions-item>
          <el-descriptions-item label="备用电话">{{ detail.contractSnapshot.phoneBackup || '未填写' }}</el-descriptions-item>
          <el-descriptions-item label="签订日期">{{ detail.contractSnapshot.signDate }}</el-descriptions-item>
          <el-descriptions-item label="户籍住所" :span="2">{{ detail.contractSnapshot.address }}</el-descriptions-item>
          <el-descriptions-item label="签署时间" :span="2">{{ detail.signedAt }}</el-descriptions-item>
        </el-descriptions>
        <h4>合同正文</h4>
        <div class="terms-box">
          <p v-for="(term, index) in detail.contractSnapshot.terms" :key="index">{{ term.head }}{{ term.text }}</p>
        </div>
        <h4>乙方签名</h4>
        <div class="signature-box">
          <img v-if="signatureUrl" :src="signatureUrl" alt="合同签名" />
          <span v-else>签名图片加载中…</span>
        </div>
      </div>
      <span slot="footer"><el-button @click="detailVisible = false">关闭</el-button></span>
    </el-dialog>
  </div>
</template>

<script>
import { listMiniPrograms } from '@/api/device'
import { listContracts, getContract, getContractSignature, downloadContractPdf } from '@/api/contract'
import { saveAs } from 'file-saver'

export default {
  name: 'ContractManagement',
  data() {
    return {
      loading: false,
      downloadingIds: [],
      detailLoading: false,
      detailVisible: false,
      contracts: [],
      miniPrograms: [],
      detail: null,
      signatureUrl: '',
      total: 0,
      dateRange: [],
      activityFilters: [
        { key: 'viewStatus', label: '查看', timestamp: 'viewedAt' },
        { key: 'downloadStatus', label: '下载', timestamp: 'downloadedAt' }
      ],
      queryParams: { pageNum: 1, pageSize: 10, appId: '', keyword: '', viewStatus: '', downloadStatus: '' }
    }
  },
  created() {
    listMiniPrograms().then(response => { this.miniPrograms = response.data || [] })
    this.getList()
  },
  methods: {
    async downloadPdf(row) {
      if (this.downloadingIds.includes(row.id)) return
      this.downloadingIds.push(row.id)
      try {
        const pdf = await downloadContractPdf(row.id)
        if (!pdf.type.includes('application/pdf')) {
          const error = JSON.parse(await pdf.text())
          throw new Error(error.msg || '合同下载失败')
        }
        saveAs(pdf, `${row.contractNo}.pdf`)
        this.getList()
      } catch (error) {
        this.$modal.msgError(error.message || '合同下载失败，请重试')
      } finally {
        this.downloadingIds = this.downloadingIds.filter(id => id !== row.id)
      }
    },
    miniProgramLabel(item) {
      return item.appId === 'h5-web' ? item.companyName + '（H5）' : item.companyName
    },
    formatTime(value) {
      return value ? new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }) : ''
    },
    getList() {
      this.loading = true
      const [startDate, endDate] = this.dateRange || []
      listContracts({ ...this.queryParams, startDate, endDate }).then(response => {
        this.total = response.data.total || 0
        this.contracts = response.data.rows || []
      }).finally(() => { this.loading = false })
    },
    handleQuery() {
      this.queryParams.pageNum = 1
      this.getList()
    },
    resetQuery() {
      this.queryParams.keyword = ''
      this.queryParams.appId = ''
      this.queryParams.viewStatus = ''
      this.queryParams.downloadStatus = ''
      this.dateRange = []
      this.handleQuery()
    },
    openDetail(row) {
      this.detailVisible = true
      this.detailLoading = true
      this.detail = null
      Promise.all([getContract(row.id), getContractSignature(row.id)]).then(([response, image]) => {
        this.detail = response.data
        this.signatureUrl = window.URL.createObjectURL(image)
      }).catch(() => {
        this.$modal.msgError('合同详情加载失败')
      }).finally(() => { this.detailLoading = false; this.getList() })
    },
    clearSignatureUrl() {
      if (this.signatureUrl) window.URL.revokeObjectURL(this.signatureUrl)
      this.signatureUrl = ''
    }
  }
}
</script>

<style scoped>
.contract-detail h4 { margin: 22px 0 10px; }
.terms-box { max-height: 260px; overflow-y: auto; padding: 12px; border: 1px solid #ebeef5; line-height: 1.8; color: #606266; }
.terms-box p { margin: 0 0 12px; white-space: pre-wrap; }
.signature-box { min-height: 100px; padding: 16px; border: 1px dashed #dcdfe6; }
.signature-box img { max-width: 280px; max-height: 140px; object-fit: contain; }
</style>
