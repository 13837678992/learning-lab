<script>
export default {
  functional: true,
  render: (h, data) => {
    const arr = []
    const params = {
      row: data.props.scope.row,
      index: data.props.scope.$index,
    }
    const ele = data.props.render(h, params)
    arr.push(ele)
    return h('span', arr, '')
  },
}
</script>
