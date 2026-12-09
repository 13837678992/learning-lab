<template>
  <div class="form-container" :id="formContainerId">
    <el-form
      ref="form"
      :model="form"
      class="filter-container"
      :class="{ 'responsive-query': formConfig.responsive }"
      :size="formConfig.size"
      @submit.native.prevent
      :label-position="formConfig.labelPosition || 'right'"
      :label-width="commonLabelWidth + 'px'"
      :validate-on-rule-change="false"
      inline
    >
      <el-form-item
        :label="item.label"
        :prop="item.prop"
        :rules="getRules(item, form)"
        v-for="(item, index) in formList"
        :key="index"
        v-show="showMethod(item, form)"
      >
        <component v-if="item.control" :is="item.control" v-model="form[item.prop]" v-bind="item.controlProps"
          :id="item.prop" :class="item.class" :disabled="getDisabled(item)" />
        <div v-else-if="item.type == 'selectTree'">
          <el-select
            v-model="form[item.prop]"
            :class="item.class || ''"
            :placeholder="item.placeholder ? item.placeholder : '请选择' + item.label"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            :ref="'selectTree' + item.prop"
            filterable
            class="selectTree"
            clearable
            :disabled="getDisabled(item)"
            :popper-append-to-body="false"
            :filter-method="a => filterMethod(a, item)"
            @blur="a => selectTreeBlur(a, item)"
            @focus="selectTreeFocus"
          >
            <el-option
              style="height: auto; padding: 0"
              :label="
                item.showKey
                  ? treeValue[item.nodeKey] + ': ' + treeValue[item.labelProp]
                  : treeValue[item.nodeKey]
              "
              :value="treeValue[item.nodeKey]"
            >
              <el-tree
                v-if="selectTreeShow"
                accordion
                style="font-weight: 400"
                :expand-on-click-node="false"
                :default-expand-all="isExpanded"
                highlight-current
                @node-click="nodeClick($event, item)"
                :node-key="item.nodeKey"
                :ref="'tree' + item.prop"
                :data="item.treeData"
                :props="{
                  children: 'children',
                  label: item.labelProp,
                }"
                :current-node-key="form[item.prop]"
                :default-expanded-keys="[form[item.prop]]"
                :filter-node-method="(a, b) => filterNodeMethod(a, b, item)"
              >
                <span slot-scope="{ data }" class="cutstom-tree-node">
                  <span
                    v-if="
                      Array.isArray(data[item.childrenProp]) && data[item.childrenProp].length > 0
                    "
                  >
                    <i
                      class="fa fa-folder-o"
                      style="background: #ffd767; color: #ffd767; font-weight: 500"
                      aria-hidden="true"
                    />
                  </span>
                  <span v-else>
                    <i
                      class="fa fa-file-text-o"
                      aria-hidden="true"
                      style="background: #a1c4fd; color: #a1c4fd; font-weight: 500"
                    />
                  </span>
                  <span style="font-size: 15px">
                    {{
                      Array.isArray(data[item.childrenProp]) && data[item.childrenProp].length > 0
                        ? data[item.nodeKey] +
                          ' | ' +
                          data[item.labelProp] +
                          '(' +
                          data[item.childrenProp].length +
                          ')'
                        : data[item.nodeKey] + ' | ' + data[item.labelProp]
                    }}
                  </span>
                </span>
              </el-tree>
            </el-option>
          </el-select>
        </div>
        <div v-if="item.type == 'cascader'">
          <el-cascader
            :show-all-levels="false"
            :options="item.data"
            :props="{
              expandTrigger: item.expandTrigger ? item.expandTrigger : 'click',
              multiple: item.multiple == true,
            }"
            filterable
            collapse-tags
            clearable
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            @change="formMethods(item, index, 'change')"
            @clear="formMethods(item, index, 'clear')"
            v-model="form[item.prop]"
            :class="item.class || ''"
            :placeholder="item.placeholder ? item.placeholder : '请选择' + item.label"
          ></el-cascader>
        </div>
        <div v-if="item.type == 'input'">
          <el-input
            v-model="form[item.prop]"
            :class="item.class || ''"
            :placeholder="item.placeholder ? item.placeholder : '请输入' + item.label"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            :disabled="getDisabled(item)"
            :maxlength="item.maxlength"
            clearable
            :multiple="item.multiple"
            @input="formMethods(item, index, 'input')"
            @blur="formMethods(item, index, 'blur')"
            :show-word-limit="item.showWordLimit != false"
            :id="item.prop"
            @clear="formMethods(item, index, 'clear')"
          ></el-input>
          <span v-if="item.slotName" class="slot">
            <template>
              <slot :name="item.slotName" :row="{ item, form }"></slot>
            </template>
          </span>
        </div>
        <div v-if="item.type == 'inputNumber'">
          <el-input-number
            v-model.trim="form[item.prop]"
            :placeholder="item.placeholder ? item.placeholder : '请输入' + item.label"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            :disabled="getDisabled(item)"
            :maxlength="item.maxlength"
            clearable
            :multiple="item.multiple"
            :min="item.min || (item.allowNegative == true ? -Infinity : 0)"
            :max="
              item.max ||
              (item.maxlength && parseFloat(`${'9'.repeat(item.maxlength)}.99`)) ||
              Infinity
            "
            :precision="item.precision === 0 ? 0 : item.precision || 2"
            :controls="item.controls != null ? item.controls : true"
            @change="formMethods(item, index, 'change')"
            :show-word-limit="item.showWordLimit != false"
            @clear="formMethods(item, index, 'clear')"
            @blur="formMethods(item, index, 'blur')"
            @input="formMethods(item, index, 'input')"
          ></el-input-number>
          <span v-if="item.slotName" class="slot">
            <template>
              <slot :name="item.slotName" :row="{ item, form }"></slot>
            </template>
          </span>
        </div>
        <div v-if="item.type == 'textarea'">
          <el-input
            type="textarea"
            v-model.trim="form[item.prop]"
            :placeholder="item.placeholder ? item.placeholder : '请输入' + item.label"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            :autosize="{ minRows: item.minRows || 2, maxRows: item.maxRows || 6 }"
            :disabled="getDisabled(item)"
            :maxlength="item.maxlength"
            :show-word-limit="item.showWordLimit != false"
            @input="formMethods(item, index, 'input')"
            @blur="formMethods(item, index, 'blur')"
          ></el-input>
          <span v-if="item.slotName" class="slot">
            <template>
              <slot :name="item.slotName" :row="{ item, form }"></slot>
            </template>
          </span>
        </div>
        <div v-if="item.type == 'select'">
          <el-select
            v-model="form[item.prop]"
            :popper-class="item.class || ''"
            :disabled="getDisabled(item)"
            :placeholder="item.placeholder ? item.placeholder : '请选择' + item.label"
            clearable
            filterable
            :ref="item.prop + 'Ref'"
            :id="item.prop"
            :multiple="!!item.multiple"
            :collapse-tags="item.collapseTags == true"
            @change="formMethods(item, index, 'change')"
            @clear="formMethods(item, index, 'clear')"
            @focus="formMethods(item, index, 'focus')"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            :remote="!!item.remote"
            reserve-keyword
            :remote-method="item.remoteMethod"
          >
            <el-option
              v-for="(itemChild, index) in optionsFor(item)"
              :key="index"
              :label="
                item.showKey
                  ? JSON.parse(JSON.stringify(itemChild.key + ': ' + itemChild.val))
                  : itemChild.val
              "
              :value="itemChild.key"
            ></el-option>
          </el-select>
          <span v-if="item.slotName" class="slot">
            <template>
              <slot :name="item.slotName" :row="{ item, form }"></slot>
            </template>
          </span>
        </div>
        <div v-if="item.type == 'date'">
          <el-date-picker
            v-model="form[item.prop]"
            :class="item.class || ''"
            :disabled="getDisabled(item)"
            :placeholder="item.placeholder ? item.placeholder : '请选择' + item.label"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            type="date"
            :value-format="item.valueFormat || 'yyyyMMdd'"
            clearable
            @clear="formMethods(item, index, 'clear')"
            :picker-options="pickerOptions(item)"
            :id="item.prop"
          ></el-date-picker>
        </div>
        <div v-if="item.type == 'year'">
          <el-date-picker
            :disabled="getDisabled(item)"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            v-model="form[item.prop]"
            :class="item.class || ''"
            type="year"
            placeholder="请选择年份"
            :value-format="item.valueFormat || 'yyyy'"
            clearable
            @clear="formMethods(item, index, 'clear')"
          ></el-date-picker>
        </div>
        <div v-if="item.type == 'month'">
          <el-date-picker
            :disabled="getDisabled(item)"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            v-model="form[item.prop]"
            :class="item.class || ''"
            type="month"
            :format="item.format || 'MM 月'"
            placeholder="请选择月份"
            :value-format="item.valueFormat || 'MM'"
            clearable
            @clear="formMethods(item, index, 'clear')"
          ></el-date-picker>
        </div>
        <div v-if="item.type == 'time'">
          <el-time-picker
            v-model="form[item.prop]"
            :class="item.class || ''"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            :disabled="getDisabled(item)"
            :placeholder="item.placeholder ? item.placeholder : '请选择' + item.label"
            clearable
            @clear="formMethods(item, index, 'clear')"
            :value-format="item.valueFormat || 'HHmmss'"
          ></el-time-picker>
        </div>
        <div v-if="item.type == 'dateTime'">
          <el-date-picker
            v-model="form[item.prop]"
            :class="item.class || ''"
            :disabled="getDisabled(item)"
            placeholder="请选择日期时间"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            type="datetime"
            :value-format="item.valueFormat || 'yyyyMMddHHmmss'"
            clearable
            @clear="formMethods(item, index, 'clear')"
            :picker-options="pickerOptions(item)"
          ></el-date-picker>
        </div>
        <div v-if="item.type == 'radioGroup'">
          <el-radio-group
            v-model="form[item.prop]"
            :class="item.class || ''"
            @change="formMethods(item, index, 'change')"
          >
            <el-radio
              :label="item.key"
              :key="index"
              :disabled="getDisabled(item)"
              v-for="(item, index) in item.radioGroupList"
            >
              {{ item.val }}
            </el-radio>
          </el-radio-group>
        </div>
        <div v-if="item.type == 'checkBox'">
          <el-checkbox-group v-model="form[item.prop]" :class="item.class || ''">
            <el-checkbox
              :label="item1.key"
              :key="index"
              v-for="(item1, index) in item.checkBoxList ||
              $store.state.common.dictList[item.tcKey]"
              :disabled="item1.disabled"
            >
              {{ item1.val }}
            </el-checkbox>
          </el-checkbox-group>
        </div>
        <div v-if="item.type == 'password'">
          <el-input
            type="password"
            v-model="form[item.prop]"
            :class="item.class || ''"
            :placeholder="item.placeholder ? item.placeholder : '请输入' + item.label"
            :style="{
              width: item.width
                ? controlWidth(item.width)
                : commonWidth + 'px',
            }"
            :show-password="true"
            :disabled="getDisabled(item)"
            :maxlength="item.maxlength"
            clearable
            :multiple="item.multiple"
            @input="formMethods(item, index, 'input')"
            @blur="formMethods(item, index, 'blur')"
            :show-word-limit="item.showWordLimit != false"
            @clear="formMethods(item, index, 'clear')"
          ></el-input>
          <span v-if="item.slotName" class="slot">
            <template>
              <slot :name="item.slotName" :row="{ item, form }"></slot>
            </template>
          </span>
        </div>
      </el-form-item>
    </el-form>
    <div
      class="form-buttons"
      :class="{ 'query-buttons': formConfig.responsive }"
      v-if="
        Array.isArray(formConfig.buttonShowList) &&
        formConfig.buttonShowList.length > 0
      "
    >
      <span>
        <el-button
          v-for="(item, index) in formConfig.buttonShowList"
          :key="index"
          v-show="item.showMethod ? item.showMethod(item, form) : true"
          @click="buttonClick(item)"
          :type="item.buttonType || (formConfig.responsive ? 'default' : 'primary')"
          :size="formConfig.size"
          :plain="!formConfig.responsive"
          :loading="typeof item.loading === 'function' ? item.loading() : item.loading"
          :disabled="((item.name || item) === 'download' && downButton) || getButtonDisabled(item)"
        >
          {{ item.buttonName || buttonList[item.name || item].name || '' }}
        </el-button>
      </span>
    </div>
  </div>
</template>
<script>
import dayjs from 'dayjs'
import cloneDeep from 'lodash/cloneDeep'

const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key)
function stableStringify(obj) {
  if (Array.isArray(obj)) {
    return `[${obj.map(stableStringify).join(',')}]`
  }
  if (obj && typeof obj === 'object') {
    return `{${Object.keys(obj)
      .sort()
      .map(k => `"${k}":${stableStringify(obj[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(obj)
}
export default {
  name: 'From',
  props: {
    dictionaries: { type: Object, default: null },
    //表单所有配置
    formConfig: {
      type: Object,
      required: true,
      default: () => {
        return {}
      },
    },
  },
  watch: {
    formConfig: {
      handler() {
        this.formList = cloneDeep(this.formConfig.formList)
        this.getForm()
        this.getLabelWidth()

        this.$nextTick(() => {
          this.getFormCol()
        })
      },
      immediate: true,
      deep: true,
    },
  },
  data() {
    return {
      formContainerId: 'formContainer' + this._uid,
      selectTreeShow: true, //渲染树形
      isExpanded: false, //是否默认全部展开
      treeValue: {}, //绑定的某个值
      formList: [], //深克隆表单配置
      commonLabelWidth: 0, //表单宽度
      commonWidth: 220, //表单控件宽度
      rulesObj: {}, //动态生成校验规则
      spanNum: 12, ////表单一行24/n
      downButton: false, //下载按钮置灰
      form: {}, //表单
      //按钮配置
      buttonList: {
        query: {
          name: '查询',
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            } else {
              this.$refs.form.validate(valid => {
                if (valid) {
                  this.$parent.submit()
                } else {
                  setTimeout(() => {
                    let isError = document.getElementsByClassName('is-error')
                    isError[0].scrollIntoView({
                      block: 'center',
                      behavior: 'smooth',
                    })
                  })
                  return false
                }
              })
            }
          },
        },
        reset: {
          name: '重置',
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            } else {
              this.$refs.form.resetFields()
              this.getForm()
            }
          },
        },
        add: {
          name: '新增',
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            } else {
              this.$parent.showCommonFormDialog('add', data.buttonName || '新增')
            }
          },
        },
        download: {
          name: '下载excel',
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            } else {
              this.$parent.download()
            }
          },
        },
        download1: {
          name: '下载模板',
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            } else {
              if (data.mouldName) {
                window.location.href = ['local'].includes(process.env.ENV_CONFIG)
                  ? `/static/${data.mouldName}`
                  : `../${process.env.ASSETS_PUBLIC_PATH}/static/${data.mouldName}`
              } else {
                this.$message({
                  message: '请配置该模板名称！',
                  type: 'error',
                })
              }
            }
          },
        },
        upload: {
          name: '上传',
          type: 'warning',
          icon: 'el-icon-upload2',
          plain: true,
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            } else {
              this.$parent.showUploadDialog()
            }
          },
        },
        mulDelete: {
          name: '批量删除',
          type: 'danger',
          icon: 'el-icon-delete',
          plain: true,
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            }
          },
        },
        commonForm: {
          name: '表单',
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            } else {
              this.$parent.showCommonFormDialog(data)
            }
          },
        },
        default: {
          name: '默认',
          method: data => {
            if (data.method) {
              data.method(this.form, this.formList)
            } else {
              console.log('默认按钮触发了')
            }
          },
        },
        defaultValidate: {
          name: '默认',
          method: data => {
            this.$refs.form.validate(valid => {
              if (valid) {
                if (data.method) {
                  data.method(this.form, this.formList)
                } else {
                  console.log('默认按钮触发了')
                }
              } else {
                setTimeout(() => {
                  let isError = document.getElementsByClassName('is-error')
                  isError[0].scrollIntoView({
                    block: 'center',
                    behavior: 'smooth',
                  })
                })
                return false
              }
            })
          },
        },
      },
      cacheMapOptinon: {},
    }
  },
  created() {
    this.formConfig.formList.forEach((it, ind) => {
      it.focusMethod && this.formMethods(it, ind, 'focus')
    })
  },
  methods: {
    optionsFor(item) {
      const dictionaries = this.dictionaries || this.$store?.state?.common?.dictList || {}
      return item.selectList || dictionaries[item.tcKey] || []
    },
    controlWidth(width) {
      return /^\d+$/.test(String(width)) ? width + 'px' : width
    },
    getButtonDisabled(item) {
      if (!has(item, 'disabled')) return false
      if (typeof item.disabled == 'function') {
        return item.disabled(this.form, this.formList)
      }
      if ([false, true].includes(item.disabled)) {
        return item.disabled
      }
      return false
    },
    //动态处理表单控件是否置灰
    getDisabled(item) {
      if (!has(item, 'disabled')) return false
      if (typeof item.disabled == 'function') {
        return item.disabled(this.form[item.prop], this.form, this.formList)
      }
      if ([false, true].includes(item.disabled)) {
        return item.disabled
      }
      return false
    },
    //按钮点击
    buttonClick(data) {
      const button = this.buttonList[data.name || data]
      if (button) button.method(data)
      else if (typeof data.method === 'function') data.method(this.form, this.formList)
    },
    //是否显示
    showMethod(item, form) {
      let a = true
      if ([true, false].includes(item.showMethod)) {
        a = item.showMethod
      } else if (typeof item.showMethod == 'function') {
        a = item.showMethod(form[item.prop], form)
      }
      return a
    },
    //处理表单校验
    getRules(data, form) {
      let list = []
      if (typeof data.required == 'function') {
        let bol = data.required(data, form)
        list.push({
          required: bol,
          message: data.label + '不能为空',
          trigger: ['select', 'checkBox', 'date', 'year'].includes(data.type) ? 'change' : 'blur',
        })
      } else if ([true, false].includes(data.required)) {
        list.push({
          required: data.required,
          message: data.label + '不能为空',
          trigger: ['select', 'checkBox', 'date', 'year'].includes(data.type) ? 'change' : 'blur',
        })
      }
      //判断是否有自定义
      let rules = data.rules
      if (rules && Array.isArray(rules) && rules.length > 0) {
        rules.forEach(x => {
          if (x.validator) {
            list.push({
              ...x,
              validator: (rule, value, callback) => {
                return x.validator(rule, value, callback, form)
              },
            })
          } else {
            list.push(x)
          }
        })
      }
      return list
    },
    //计算表单LabelWidth
    getLabelWidth() {
      const labelWidthConfig = this.formConfig.labelWidth || this.formList.labelWidth
      if (labelWidthConfig) {
        return (this.commonLabelWidth = String(labelWidthConfig).replace('px', ''))
      }
      let labelWidth = 0
      let list = this.formList
      if (Array.isArray(list) && list.length > 0) {
        list.forEach(x => {
          let width = this.getContentWidth(x.label)
          labelWidth = width > labelWidth ? width : labelWidth
        })
      }
      this.commonLabelWidth = labelWidth > 80 ? labelWidth : 80
    },
    //或者内容宽度
    getContentWidth(data) {
      if (!data) return 0
      let width = 0
      let str = data.toString().trim()
      for (let char of str) {
        //英文字符
        if ((char >= 'A' && char <= 'Z') || (char >= 'a' && char <= 'z')) {
          width += 12.5
        }
        //中文
        else if (char >= '\u4e00' && char <= '\u9fa5') {
          width += 18
        } else {
          width += 9
        }
      }
      return width
    },
    //计算表单一行几个
    getFormCol() {
      const dom = document.getElementById(this.formContainerId)
      if (!dom) return
      const domWidth = dom.getBoundingClientRect().width
      const num = Math.trunc(domWidth / (this.commonWidth + this.commonLabelWidth + 10))
      this.spanNum = 24 / num
    },
    //树形
    selectTreeFocus() {
      this.selectTreeShow = false
      setTimeout(() => {
        this.selectTreeShow = true
      }, 100)
    },
    //树形blur事件
    selectTreeBlur(a, item) {
      this.$refs.form.validateField(item.prop)
    },
    //树形节点点击
    nodeClick(data, item) {
      this.treeValue = data
      this.form[item.prop] = data[item.nodeKey]
      if (item.nodeClickMethod) {
        item.nodeClickMethod(data, this.form)
      }
      this.$nextTick(() => {
        this.$refs['selectTree' + item.prop][0].blur() //下拉框消失
        this.$refs.form.clearValidate(item.prop)
        let nodes = this.$refs['tree' + item.prop][0].store.nodesMap
        for (let key in nodes) {
          nodes[key].expanded = false
          if (nodes[key].childNodes.length > 0) {
            nodes[key].childNodes.map(x => {
              x.expanded = false
            })
          }
        }
        this.isExpanded = false
      })
    },
    //搜索逻辑
    filterMethod(data, item) {
      this.$nextTick(() => {
        if (data) {
          this.$refs['tree' + item.prop][0].filter(data)
        } else {
          let nodes = this.$refs['tree' + item.prop][0].store.nodesMap
          for (let key in nodes) {
            nodes[key].expanded = false
            if (nodes[key].childNodes.length > 0) {
              nodes[key].childNodes.map(x => {
                x.expanded = false
              })
            }
          }
          this.isExpanded = false
        }
      })
    },
    //tree节点过滤
    filterNodeMethod(value, data, item) {
      if (!value) {
        return true
      } else {
        return (
          data[item.labelProp].indexOf(value) !== -1 || data[item.nodeKey].indexOf(value) !== -1
        )
      }
    },

    //获取参数
    getFormData(data) {
      let formConfig = this.formConfig
      if (has(formConfig, 'defaultForm')) {
        const value =
          formConfig.defaultForm[data.prop] === 0
            ? '0'
            : Array.isArray(formConfig.defaultForm[data.prop] || '')
            ? formConfig.defaultForm[data.prop]
            : (formConfig.defaultForm[data.prop] || '').toString().trim()
        if (data.type == 'date') {
          if (value && value.length == (data.valueFormat || 'yyyyMMdd').length) {
            return value || dayjs(value).format((data.valueFormat || 'yyyyMMdd').toUpperCase())
          } else {
            return ''
          }
        } else if (data.type == 'time') {
          if (value && value.length == (data.valueFormat || 'HHmmss').length) {
            return value
          } else {
            return ''
          }
        } else if (
          ['cascader', 'checkBox'].includes(data.type) ||
          (data.type == 'select' && data.multiple == true)
        ) {
          let list = []
          if (value) {
            if (Array.isArray(value)) {
              list = value
            } else if (value.includes(',') || value.includes('.')) {
              list = value.split(',') || value.split('.')
            } else {
              list = [value]
            }
          }
          return list
        } else if (data.type == 'inputNumber') {
          return value == '' ? 0 : Number(value)
        } else {
          return value
        }
      } else {
        if (
          ['cascader', 'checkBox'].includes(data.type) ||
          (data.type == 'select' && data.multiple == true)
        ) {
          return []
        } else if (data.type == 'inputNumber') {
          return 0
        } else {
          return ''
        }
      }
    },
    //处理表单组件v-model
    getForm() {
      this.form = {}
      let list = this.formList
      if (Array.isArray(list) && list.length > 0) {
        list.forEach(x => {
          this.$set(this.form, x.prop, this.getFormData(x))
        })
      }
    },
    //日期禁止时间方法
    pickerOptions(data) {
      if (data.datePickerOptions) return data.datePickerOptions(this.form)
      if (!data.noCheckDate) {
        if (data.isStartDate) {
          return {
            disabledDate: time => {
              let dateMethodDisabled = false
              let dateDisabled = false
              // 获取表单中的结束日期
              let endDate = this.form[data.endDateProp || 'endDate']

              if (endDate) {
                let endDayjs = dayjs(endDate).format('YYYY-MM-DD')
                let endTime = new Date(endDayjs).getTime()

                // 配置项：跨度数值 和 单位 (默认 'day')
                let num = data.disabledDateNum || 0
                let unit = data.dateUnit || 'day'
                if (num > 0) {
                  if (unit === 'year') {
                    // 【按年计算】结束日期往前推 N 年
                    // 逻辑：开始时间 < (结束日期 - N年) 或者 开始时间 > 结束日期
                    let minTime = dayjs(endDayjs).subtract(num, 'year').startOf('day').valueOf()
                    dateDisabled = time.getTime() < minTime || time.getTime() > endTime
                  } else {
                    // 【按天计算】原有逻辑
                    let milliSecondsPerDay = 24 * 60 * 60 * 1000
                    let minTime = endTime - num * milliSecondsPerDay
                    dateDisabled = time.getTime() < minTime || time.getTime() > endTime
                  }
                } else {
                  // 没有配置跨度，默认只能选结束日期当天或之前（根据原逻辑：time > endTime 被禁用，即只能选 <= endTime）
                  // 原逻辑中若无 num，通常只限制不能大于结束日期
                  dateDisabled = time.getTime() > endTime
                }
              }

              if (data.disabledMethods) {
                dateMethodDisabled = data.disabledMethods(dayjs(time).format('YYYYMMDD'))
              }
              return dateMethodDisabled || dateDisabled
            },
          }
        } else {
          return {
            disabledDate: time => {
              let dateMethodDisabled = false
              let dateDisabled = false
              let beginDate = this.form[data.startDateProp || 'startDate']

              if (beginDate) {
                // 使用 dayjs 标准化开始日期
                let startDayjs = dayjs(beginDate).format('YYYY-MM-DD')
                let startTime = new Date(startDayjs).getTime()

                // 获取跨度和单位 (默认单位 'day')
                let num = data.disabledDateNum || 0
                let unit = data.dateUnit || 'day'

                if (num > 0) {
                  if (unit === 'year') {
                    // 【按年计算】开始日期 加上 N 年
                    // 注意：保持原逻辑习惯，通常结束日期包含当天，所以这里计算最大允许时间
                    let maxAllowedTime = dayjs(startDayjs).add(num, 'year').endOf('day').valueOf()
                    let minAllowedTime = dayjs(startDayjs).subtract(1, 'day').endOf('day').valueOf() // 保持原逻辑：不能早于开始日期前一天

                    // 逻辑：时间 > (开始日期 + N年) 或者 时间 < (开始日期 - 1天)
                    dateDisabled =
                      time.getTime() > maxAllowedTime || time.getTime() < minAllowedTime
                  } else {
                    // 【按天计算】原有逻辑
                    let milliSecondsPerDay = 24 * 60 * 60 * 1000
                    let maxAllowedTime = startTime + num * milliSecondsPerDay
                    let minAllowedTime = startTime - 1 * milliSecondsPerDay

                    dateDisabled =
                      time.getTime() > maxAllowedTime || time.getTime() < minAllowedTime
                  }
                } else {
                  // 没有配置跨度，默认只能选开始日期当天或之后
                  let minAllowedTime = startTime - 1 * 24 * 60 * 60 * 1000
                  dateDisabled = time.getTime() < minAllowedTime
                }
              }

              if (data.disabledMethods) {
                dateMethodDisabled = data.disabledMethods(dayjs(time).format('YYYYMMDD'))
              }
              return dateMethodDisabled || dateDisabled
            },
          }
        }
      }
    },
    formMethods(data, ind, type) {
      let method = type + 'Method'
      let refName = data.prop + 'Ref'
      if (data[method]) {
        if (type == 'focus') {
          if (data.cache == undefined || data.cache.length == 0) {
            if (this.optionsFor(this.formList[ind]).length === 0) {
              data[method](
                this.form[data.prop],
                this.form,
                this.formList,
                (this.$refs[refName] && this.$refs[refName][0]) || '',
              ).then(res => {
                this.formList[ind].selectList = res
              })
            } else {
              return
            }
          } else {
            const key = data.prop + stableStringify(data.cache.map(prop => this.form[prop]))
            if (this.cacheMapOptinon[key]) {
              this.formList[ind].selectList = this.cacheMapOptinon[key]
            } else {
              data[method](
                this.form[data.prop],
                this.form,
                this.formList,
                (this.$refs[refName] && this.$refs[refName][0]) || '',
              ).then(res => {
                this.formList[ind].selectList = this.cacheMapOptinon[key] = res
              })
            }
          }
        } else {
          data[method](
            this.form[data.prop],
            this.form,
            this.formList,
            (this.$refs[refName] && this.$refs[refName][0]) || '',
          )
        }
      }
      //自带过滤
      if (type == 'input') {
        // this.form[data.prop] =
        //   data.needInputDefault == false ? this.form[data.prop] : this.form[data.prop].replace(/\s+/g, "") //过滤空格
        if (data.reg) this.form[data.prop] = this.form[data.prop].replace(data.reg, '')
      }
    },
  },
  mounted() {
    this.$refs.form.resetFields()
  },
}
</script>
<style lang="scss" scoped>
.responsive-query {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 265px), 1fr));
  gap: 0 16px;
}
.responsive-query .el-form-item {
  min-width: 0;
  margin: 0 0 12px;
}
.responsive-query ::v-deep .el-form-item__content {
  display: block;
}
.form-buttons {
  margin-bottom: 10px;
}
.query-buttons {
  margin: 4px 0 14px;
}
::v-deep .slot {
  display: inline-block;
}
</style>
