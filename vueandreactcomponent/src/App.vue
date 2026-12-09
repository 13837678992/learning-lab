<template>
  <div id="app">
    <header v-if="activeTab !== 'report'" class="page-header">
      <h1>非实时高龄购买白名单管理</h1>
    </header>
    <el-tabs v-model="activeTab">
      <el-tab-pane label="Crud配置式实现" name="crud">
        <WhitelistCrud v-if="activeTab === 'crud'" />
      </el-tab-pane>
      <el-tab-pane label="Element独立实现" name="element">
        <WhitelistElement v-if="activeTab === 'element'" />
      </el-tab-pane>
      <el-tab-pane label="月度策略报告" name="report">
        <MonthlyStrategyReport v-if="activeTab === 'report'" />
      </el-tab-pane>
    </el-tabs>
  </div>
</template>

<script>
import MonthlyStrategyReport from './components/MonthlyStrategyReport.vue'
import WhitelistCrud from './views/WhitelistCrud.vue'
import WhitelistElement from './views/WhitelistElement.vue'

export default {
  name: 'App',
  components: { MonthlyStrategyReport, WhitelistCrud, WhitelistElement },
  data() {
    return { activeTab: 'crud' }
  },
}
</script>

<style scoped>
#app {
  min-width: 0;
  margin: 16px;
  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', 'Microsoft YaHei', sans-serif;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
  color: #2c3e50;
}
.page-header h1 {
  margin: 0 0 12px;
  font-size: 22px;
  font-weight: 600;
}
</style>
