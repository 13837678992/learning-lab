import { useCallback, useMemo, useState } from "react";
import {
  App,
  Button,
  Card,
  Input,
  Modal,
  Popconfirm,
  Select,
  Tag,
  Tooltip,
  Empty,
} from "antd";
import {
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  FileAddOutlined,
  CodeOutlined,
  SearchOutlined,
} from "@ant-design/icons";

/* ── 数据模型 ── */
interface Snippet {
  id: string;
  title: string;
  content: string;
  category: string;
  copyCount: number;
  createdAt: number;
  updatedAt: number;
}

const LS_KEY = "devtool_snippets";

function loadSnippets(): Snippet[] {
  try {
    return JSON.parse(localStorage.getItem(LS_KEY) || "[]");
  } catch {
    return [];
  }
}
function saveSnippets(list: Snippet[]) {
  localStorage.setItem(LS_KEY, JSON.stringify(list));
}

function genId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/* ── 空表单 ── */
const EMPTY_FORM = { title: "", content: "", category: "" };

export default function SnippetsPage() {
  const { message } = App.useApp();
  const [snippets, setSnippets] = useState<Snippet[]>(loadSnippets);
  const [search, setSearch] = useState("");
  const [filterCategory, setFilterCategory] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Snippet | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);

  /* ── 所有已有分类（去重） ── */
  const categories = useMemo(
    () => [...new Set(snippets.map((s) => s.category).filter(Boolean))],
    [snippets],
  );

  /* ── 筛选 + 排序 ── */
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snippets
      .filter((s) => {
        if (filterCategory && s.category !== filterCategory) return false;
        if (q && !s.title.toLowerCase().includes(q) && !s.content.toLowerCase().includes(q))
          return false;
        return true;
      })
      .sort((a, b) => b.copyCount - a.copyCount);
  }, [snippets, search, filterCategory]);

  /* ── 持久化 ── */
  const persist = useCallback((list: Snippet[]) => {
    setSnippets(list);
    saveSnippets(list);
  }, []);

  /* ── 新建 / 编辑 ── */
  const openNew = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  };
  const openEdit = (s: Snippet) => {
    setEditing(s);
    setForm({ title: s.title, content: s.content, category: s.category });
    setModalOpen(true);
  };
  const handleSave = () => {
    if (!form.title.trim()) return message.warning("请输入标题");
    if (!form.content.trim()) return message.warning("请输入内容");
    const now = Date.now();
    if (editing) {
      persist(
        snippets.map((s) =>
          s.id === editing.id
            ? { ...s, title: form.title.trim(), content: form.content, category: form.category.trim(), updatedAt: now }
            : s,
        ),
      );
      message.success("已更新");
    } else {
      const ns: Snippet = {
        id: genId(),
        title: form.title.trim(),
        content: form.content,
        category: form.category.trim(),
        copyCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      persist([ns, ...snippets]);
      message.success("已创建");
    }
    setModalOpen(false);
  };

  /* ── 删除 ── */
  const handleDelete = (id: string) => {
    persist(snippets.filter((s) => s.id !== id));
    message.success("已删除");
  };

  /* ── 复制 ── */
  const handleCopy = async (s: Snippet) => {
    try {
      await navigator.clipboard.writeText(s.content);
      persist(snippets.map((x) => (x.id === s.id ? { ...x, copyCount: x.copyCount + 1 } : x)));
      message.success("已复制到剪贴板");
    } catch {
      message.error("复制失败，请手动复制");
    }
  };

  return (
    <div className="snippets-page">
      <div className="snippets-head">
        <span className="snippets-head__title">
          <CodeOutlined />
          代码块
        </span>
      </div>

      <div className="snippets-toolbar">
        <Input
          className="snippets-search"
          placeholder="搜索标题或内容"
          prefix={<SearchOutlined />}
          allowClear
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select
          className="snippets-category-filter"
          placeholder="分类筛选"
          allowClear
          value={filterCategory}
          onChange={(v) => setFilterCategory(v ?? null)}
          options={categories.map((c) => ({ label: c, value: c }))}
        />
        <Button type="primary" icon={<FileAddOutlined />} onClick={openNew}>
          新建代码块
        </Button>
      </div>

      {filtered.length === 0 ? (
        <Empty description="暂无代码块" style={{ marginTop: 80 }} />
      ) : (
        <div className="snippets-grid">
          {filtered.map((s) => (
            <Card
              key={s.id}
              className="snippet-card"
              hoverable
              actions={[
                <Tooltip title="复制" key="copy">
                  <span className="snippet-action" onClick={() => handleCopy(s)}>
                    <CopyOutlined /> {s.copyCount > 0 && <span className="snippet-copy-count">{s.copyCount}</span>}
                  </span>
                </Tooltip>,
                <Tooltip title="编辑" key="edit">
                  <span className="snippet-action" onClick={() => openEdit(s)}>
                    <EditOutlined />
                  </span>
                </Tooltip>,
                <Popconfirm
                  key="del"
                  title="确定删除此代码块？"
                  onConfirm={() => handleDelete(s.id)}
                  okText="删除"
                  cancelText="取消"
                >
                  <span className="snippet-action snippet-action--danger">
                    <DeleteOutlined />
                  </span>
                </Popconfirm>,
              ]}
            >
              <div className="snippet-card__header">
                <span className="snippet-card__title">{s.title}</span>
                {s.category && <Tag>{s.category}</Tag>}
              </div>
              <pre className="snippet-card__content">{s.content}</pre>
            </Card>
          ))}
        </div>
      )}

      <Modal
        title={editing ? "编辑代码块" : "新建代码块"}
        open={modalOpen}
        onOk={handleSave}
        onCancel={() => setModalOpen(false)}
        okText="保存"
        cancelText="取消"
        width={640}
        destroyOnClose
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 12 }}>
          <Input
            placeholder="标题"
            value={form.title}
            onChange={(e) => setForm({ ...form, title: e.target.value })}
          />
          <Input
            placeholder="分类（可留空）"
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
            list="snippet-categories"
          />
          <datalist id="snippet-categories">
            {categories.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
          <Input.TextArea
            placeholder="代码内容"
            value={form.content}
            onChange={(e) => setForm({ ...form, content: e.target.value })}
            autoSize={{ minRows: 8, maxRows: 20 }}
            style={{ fontFamily: "Fira Code, monospace" }}
          />
        </div>
      </Modal>
    </div>
  );
}
