<template>
  <el-input
    :id="id"
    v-model="text"
    :disabled="disabled"
    placeholder="输入机构代码"
    clearable
    @input="updateCode"
    @focus="$emit('focus', $event)"
    @blur="restoreLabel"
  >
    <el-popover v-model="open" slot="append" placement="bottom-end" width="270" trigger="click" :disabled="disabled">
      <div class="organization-tree">
        <el-tree
          v-if="open"
          :data="treeData"
          :node-key="nodeKey"
          :props="{ label: labelProp, children: childrenProp }"
          :current-node-key="value"
          :expand-on-click-node="false"
          default-expand-all
          highlight-current
          @node-click="selectNode"
        >
          <span slot-scope="{ data }">{{ nodeLabel(data) }}</span>
        </el-tree>
      </div>
      <el-button slot="reference" :disabled="disabled" icon="el-icon-office-building" aria-label="选择机构" title="选择机构" />
    </el-popover>
  </el-input>
</template>

<script>
import { visibleOrgTree } from '../utils/whitelist'

export default {
  name: 'OrganizationSelect',
  props: {
    value: { type: String, default: '' },
    id: { type: String, default: undefined },
    disabled: Boolean,
    treeData: { type: Array, default: () => visibleOrgTree },
    nodeKey: { type: String, default: 'code' },
    labelProp: { type: String, default: 'name' },
    childrenProp: { type: String, default: 'children' },
    showKey: { type: Boolean, default: true }
  },
  data() {
    return { open: false, text: this.value }
  },
  watch: {
    value(value) {
      if (value !== this.text) this.restoreLabel()
    }
  },
  mounted() {
    this.restoreLabel()
  },
  methods: {
    nodeLabel(node) {
      return this.showKey ? node[this.nodeKey] + ' - ' + node[this.labelProp] : node[this.labelProp]
    },
    updateCode(text) {
      this.$emit('input', text)
    },
    findNode(code, nodes) {
      for (const node of nodes) {
        if (node[this.nodeKey] === code) return node
        const found = this.findNode(code, node[this.childrenProp] || [])
        if (found) return found
      }
    },
    restoreLabel() {
      const node = this.findNode(this.value.trim(), this.treeData)
      this.text = node ? this.nodeLabel(node) : this.value
    },
    selectNode(node) {
      this.text = this.nodeLabel(node)
      this.$emit('input', node[this.nodeKey])
      this.open = false
    }
  }
}
</script>

<style scoped>
.organization-tree {
  max-height: 280px;
  overflow: auto;
}
</style>
