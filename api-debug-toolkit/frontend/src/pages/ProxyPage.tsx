import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Alert,
  App,
  Button,
  Empty,
  Form,
  Input,
  InputNumber,
  List,
  Modal,
  Popconfirm,
  Popover,
  Segmented,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { TableProps } from "antd";
import type { EChartsOption } from "echarts";
import { BarChart, LineChart, PieChart } from "echarts/charts";
import { GridComponent, LegendComponent, TooltipComponent } from "echarts/components";
import * as echarts from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";
import {
  ApiOutlined,
  ArrowUpOutlined,
  BarChartOutlined,
  BookOutlined,
  CodeOutlined,
  QuestionCircleOutlined,
  DeleteOutlined,
  EditOutlined,
  FieldTimeOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  HistoryOutlined,
  LineChartOutlined,
  OrderedListOutlined,
  PieChartOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ProfileOutlined,
  ReloadOutlined,
  SettingOutlined,
  SyncOutlined,
  TeamOutlined,
} from "@ant-design/icons";

import * as api from "@/api/client";
import type {
  DirectoryList,
  NginxStatus,
  ProxyDefaultService,
  ProxyLogEntry,
  ProxyPerson,
  ProxyService,
  ProxyServiceMetric,
  ProxyStats,
} from "@/types";
import { MONO } from "@/theme";

echarts.use([BarChart, LineChart, PieChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer]);

interface ServiceFormValues {
  name: string;
  listen_port: number;
  path_prefix: string;
  forward_path: string;
  target_url: string;
  selected_person_id?: number | null;
  static_root: string;
  enabled: boolean;
}

interface PersonFormValues {
  name: string;
  target_url: string;
  remark?: string;
}

type StatsRange = "1h" | "6h" | "24h" | "7d";

interface LogFilterState {
  serviceId?: number | null;
  personId?: number | null;
  targetUrl?: string;
  method?: string;
  status?: string;
  q?: string;
  title?: string;
}

const DEFAULT_SERVICE: ServiceFormValues = {
  name: "",
  listen_port: 9100,
  path_prefix: "/api",
  forward_path: "/api",
  target_url: "http://127.0.0.1:8888",
  selected_person_id: null,
  static_root: "html",
  enabled: true,
};

export default function ProxyPage() {
  const { message } = App.useApp();
  const [loading, setLoading] = useState(true);
  const [people, setPeople] = useState<ProxyPerson[]>([]);
  const [services, setServices] = useState<ProxyService[]>([]);
  const [metrics, setMetrics] = useState<ProxyServiceMetric[]>([]);
  const [nginx, setNginx] = useState<NginxStatus | null>(null);
  const [stats, setStats] = useState<ProxyStats | null>(null);
  const [statsRange, setStatsRange] = useState<StatsRange>("24h");
  const [statsLoading, setStatsLoading] = useState(false);

  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<ProxyService | null>(null);
  const [serviceSaving, setServiceSaving] = useState(false);
  const [serviceForm] = Form.useForm<ServiceFormValues>();

  const [peopleManagerOpen, setPeopleManagerOpen] = useState(false);
  const [personModalOpen, setPersonModalOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<ProxyPerson | null>(null);
  const [personSaving, setPersonSaving] = useState(false);
  const [personForm] = Form.useForm<PersonFormValues>();

  const [nginxAction, setNginxAction] = useState<"" | "start" | "reload" | "refresh" | "auto">("");

  const [dirOpen, setDirOpen] = useState(false);
  const [dirLoading, setDirLoading] = useState(false);
  const [dirPath, setDirPath] = useState("");
  const [dirList, setDirList] = useState<DirectoryList | null>(null);

  const [defaultOpen, setDefaultOpen] = useState(false);
  const [defaultLoading, setDefaultLoading] = useState(false);
  const [defaultServices, setDefaultServices] = useState<ProxyDefaultService[]>([]);

  const [swaggerPath, setSwaggerPath] = useState("/api/doc.html");
  const [swaggerModalOpen, setSwaggerModalOpen] = useState(false);
  const [swaggerSaving, setSwaggerSaving] = useState(false);
  const [configOpen, setConfigOpen] = useState(false);
  const [configLoading, setConfigLoading] = useState(false);
  const [configTesting, setConfigTesting] = useState(false);
  const [configText, setConfigText] = useState("");
  const [configPath, setConfigPath] = useState("");
  const [configCheck, setConfigCheck] = useState<{ ok: boolean; output: string } | null>(null);

  const [logOpen, setLogOpen] = useState(false);
  const [logTitle, setLogTitle] = useState("代理日志");
  const [logFilters, setLogFilters] = useState<LogFilterState>({});
  const [logEntries, setLogEntries] = useState<ProxyLogEntry[]>([]);
  const [logNextOffset, setLogNextOffset] = useState<number>(-1);
  const [logLoading, setLogLoading] = useState(false);
  const [logTruncated, setLogTruncated] = useState(false);

  const loadOverview = useCallback(
    async (showLoading = true) => {
      if (showLoading) setLoading(true);
      try {
        const data = await api.getProxyOverview();
        setPeople(data.people);
        setServices(data.services);
        setNginx(data.nginx);
        setMetrics(data.metrics ?? []);
      } catch (e) {
        message.error(e instanceof api.ApiError ? e.message : "加载代理配置失败");
      } finally {
        if (showLoading) setLoading(false);
      }
    },
    [message],
  );

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  useEffect(() => {
    void api.getSettings().then((s) => setSwaggerPath(s.swagger_path || "/api/doc.html")).catch(() => {});
  }, []);

  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      setStats(await api.getProxyStats(statsRange));
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "加载代理图表失败");
    } finally {
      setStatsLoading(false);
    }
  }, [message, statsRange]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const saveSwaggerPath = useCallback(async (newPath: string) => {
    setSwaggerSaving(true);
    try {
      const s = await api.updateSettings("", "", "", "", "", newPath.trim());
      setSwaggerPath(s.swagger_path || "/swagger");
      message.success("Swagger 路径已保存");
      setSwaggerModalOpen(false);
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "保存失败");
    } finally {
      setSwaggerSaving(false);
    }
  }, [message]);

  const metricsById = useMemo(() => new Map(metrics.map((m) => [m.service_id, m])), [metrics]);
  const serviceById = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);

  const peopleOptions = useMemo(
    () => people.map((p) => ({ value: p.id, label: p.name })),
    [people],
  );
  const serviceOptions = useMemo(
    () => services.map((s) => ({ value: s.id, label: s.name })),
    [services],
  );

  async function autoReloadIfRunning() {
    if (!nginx?.running) return;
    setNginxAction("auto");
    try {
      const status = await api.reloadNginx();
      setNginx(status);
      message.success("已自动重载 Nginx");
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "自动重载失败");
    } finally {
      setNginxAction("");
    }
  }

  async function runNginx(action: "start" | "reload" | "refresh") {
    setNginxAction(action);
    try {
      const status =
        action === "start" ? await api.startNginx() : action === "reload" ? await api.reloadNginx() : await api.getNginxStatus();
      setNginx(status);
      if (action !== "refresh") message.success(status.message || (action === "start" ? "Nginx 已启动" : "Nginx 已重载"));
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "Nginx 操作失败");
      try {
        setNginx(await api.getNginxStatus());
      } catch {
        /* ignore */
      }
    } finally {
      setNginxAction("");
    }
  }

  function openCreateService() {
    const nextPort = nextListenPort(services);
    setEditingService(null);
    serviceForm.setFieldsValue({ ...DEFAULT_SERVICE, listen_port: nextPort, name: `代理 ${nextPort}` });
    setServiceModalOpen(true);
  }

  function openEditService(svc: ProxyService) {
    setEditingService(svc);
    serviceForm.setFieldsValue({
      name: svc.name,
      listen_port: svc.listen_port,
      path_prefix: svc.path_prefix,
      forward_path: svc.forward_path || svc.path_prefix,
      target_url: svc.target_url,
      selected_person_id: svc.selected_person_id,
      static_root: svc.static_root,
      enabled: svc.enabled,
    });
    setServiceModalOpen(true);
  }

  async function saveService(values: ServiceFormValues) {
    setServiceSaving(true);
    try {
      if (editingService) {
        await api.updateProxyService(editingService.id, values);
        message.success("Service 已保存");
      } else {
        await api.createProxyService(values);
        message.success("Service 已添加");
      }
      setServiceModalOpen(false);
      await loadOverview(false);
      await loadStats();
      await autoReloadIfRunning();
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "保存 Service 失败");
    } finally {
      setServiceSaving(false);
    }
  }

  async function patchService(
    id: number,
    patch: Parameters<typeof api.updateProxyService>[1],
    options: { autoReload?: boolean; success?: string } = {},
  ) {
    try {
      await api.updateProxyService(id, patch);
      if (options.success) message.success(options.success);
      await loadOverview(false);
      await loadStats();
      if (options.autoReload) await autoReloadIfRunning();
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "更新 Service 失败");
    }
  }

  async function deleteService(id: number) {
    try {
      await api.deleteProxyService(id);
      message.success("Service 已删除");
      await loadOverview(false);
      await loadStats();
      await autoReloadIfRunning();
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "删除 Service 失败");
    }
  }

  async function quickSwitchPerson(svc: ProxyService, id?: number) {
    const person = people.find((p) => p.id === id);
    await patchService(
      svc.id,
      {
        selected_person_id: id ?? null,
        ...(person ? { target_url: person.target_url } : {}),
      },
      { autoReload: true, success: person ? `已切换到 ${person.name}` : "已清除人员绑定" },
    );
  }

  function openCreatePerson() {
    setEditingPerson(null);
    personForm.setFieldsValue({ name: "", target_url: "", remark: "" });
    setPersonModalOpen(true);
  }

  function openEditPerson(person: ProxyPerson) {
    setEditingPerson(person);
    personForm.setFieldsValue({
      name: person.name,
      target_url: person.target_url,
      remark: person.remark,
    });
    setPersonModalOpen(true);
  }

  async function savePerson(values: PersonFormValues) {
    setPersonSaving(true);
    try {
      if (editingPerson) {
        await api.updateProxyPerson(editingPerson.id, {
          name: values.name,
          target_url: values.target_url,
          remark: values.remark ?? "",
        });
        message.success("人员已保存");
      } else {
        await api.createProxyPerson(values.name, values.target_url, values.remark ?? "");
        message.success("人员已添加");
      }
      setPersonModalOpen(false);
      await loadOverview(false);
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "保存人员失败");
    } finally {
      setPersonSaving(false);
    }
  }

  async function deletePerson(id: number) {
    try {
      await api.deleteProxyPerson(id);
      message.success("人员已删除");
      await loadOverview(false);
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "删除人员失败");
    }
  }

  async function loadDefaultServices() {
    setDefaultOpen(true);
    setDefaultLoading(true);
    try {
      setDefaultServices(await api.listNginxDefaultServices());
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "读取默认配置失败");
    } finally {
      setDefaultLoading(false);
    }
  }

  async function openConfigPreview() {
    setConfigOpen(true);
    setConfigLoading(true);
    setConfigCheck(null);
    try {
      const preview = await api.getNginxConfig();
      setConfigText(preview.config);
      setConfigPath(preview.config_path);
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "读取配置预览失败");
    } finally {
      setConfigLoading(false);
    }
  }

  async function testConfig() {
    setConfigTesting(true);
    try {
      const result = await api.testNginxConfig();
      setConfigCheck({ ok: result.ok, output: result.output });
      setConfigPath(result.config_path || configPath);
      if (result.ok) {
        message.success("Nginx 配置校验通过");
      } else {
        message.error("Nginx 配置校验未通过");
      }
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "配置校验失败");
    } finally {
      setConfigTesting(false);
    }
  }

  async function validateListenPort(_: unknown, value?: number) {
    if (!value) return;
    const result = await api.checkProxyPort(value, editingService?.id);
    if (!result.available) {
      throw new Error(result.message || "端口不可用");
    }
  }

  async function loadDir(path?: string) {
    setDirLoading(true);
    try {
      const data = await api.listDirectories(path);
      setDirList(data);
      setDirPath(data.path);
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "目录读取失败");
    } finally {
      setDirLoading(false);
    }
  }

  function openDirPicker() {
    setDirOpen(true);
    void loadDir(serviceForm.getFieldValue("static_root"));
  }

  async function openLogs(filters: LogFilterState = {}) {
    const svc = filters.serviceId ? serviceById.get(filters.serviceId) : null;
    setLogTitle(filters.title || (svc ? `${svc.name} · 代理日志` : "代理日志"));
    setLogFilters(filters);
    setLogEntries([]);
    setLogNextOffset(-1);
    setLogTruncated(false);
    setLogOpen(true);
    await loadMoreLogs(filters, 0, true);
  }

  async function loadMoreLogs(filters = logFilters, offset = logNextOffset, replace = false) {
    if (offset < 0) return;
    setLogLoading(true);
    try {
      const page = await api.getProxyLogs({
        service_id: filters.serviceId ?? undefined,
        person_id: filters.personId ?? undefined,
        target_url: filters.targetUrl,
        method: filters.method,
        status: filters.status,
        q: filters.q,
        since: sinceDaysAgo(7),
        offset,
        limit: 100,
      });
      setLogEntries((prev) => (replace ? page.entries : [...prev, ...page.entries]));
      setLogNextOffset(page.next_offset);
      setLogTruncated(page.truncated);
    } catch (e) {
      message.error(e instanceof api.ApiError ? e.message : "读取日志失败");
    } finally {
      setLogLoading(false);
    }
  }

  async function updateLogFilters(patch: Partial<LogFilterState>) {
    const next = { ...logFilters, ...patch };
    setLogFilters(next);
    setLogEntries([]);
    setLogNextOffset(-1);
    await loadMoreLogs(next, 0, true);
  }

  const totalRequests = metrics.reduce((sum, m) => sum + m.request_count, 0);

  const serviceColumns: TableProps<ProxyService>["columns"] = [
    {
      title: "启用",
      dataIndex: "enabled",
      width: 60,
      render: (_: boolean, svc) => (
        <Switch
          size="small"
          checked={svc.enabled}
          onChange={(enabled) => void patchService(svc.id, { enabled }, { autoReload: true })}
        />
      ),
    },
    {
      title: "Service",
      dataIndex: "name",
      width: 170,
      render: (_: string, svc) => (
        <Space direction="vertical" size={2}>
          <Typography.Text strong>{svc.name}</Typography.Text>
          <span className="proxy-service-url mono">http://localhost:{svc.listen_port}</span>
        </Space>
      ),
    },
    {
      title: "路径",
      width: 150,
      render: (_, svc) => (
        <Space direction="vertical" size={2}>
          <span><Tag color="cyan">入口</Tag><span className="mono">{svc.path_prefix}</span></span>
          <span><Tag color="geekblue">转发</Tag><span className="mono">{svc.forward_path || svc.path_prefix}</span></span>
        </Space>
      ),
    },
    {
      title: "目标后端",
      dataIndex: "target_url",
      ellipsis: true,
      render: (v: string) => {
        try {
          const u = new URL(v);
          const base = `${u.protocol}//${u.host}`;
          return (
            <Space size={4}>
              <span className="mono proxy-target">{v}</span>
              <Tooltip title="打开 Swagger 文档">
                <Button
                  type="link"
                  size="small"
                  icon={<BookOutlined />}
                  onClick={() => window.open(`${base}${swaggerPath}`, "_blank")}
                />
              </Tooltip>
            </Space>
          );
        } catch {
          return <span className="mono proxy-target">{v}</span>;
        }
      },
    },
    {
      title: "快速切换",
      dataIndex: "selected_person_id",
      width: 140,
      render: (_: number | null, svc) => (
        <Select
          allowClear
          placeholder="选择人员"
          value={svc.selected_person_id ?? undefined}
          options={peopleOptions}
          style={{ width: "100%" }}
          onChange={(id) => void quickSwitchPerson(svc, id)}
        />
      ),
    },
    {
      title: "代理次数",
      width: 120,
      render: (_, svc) => {
        const metric = metricsById.get(svc.id);
        const last = metric?.last_access_at ? formatDateTime(metric.last_access_at) : "暂无访问";
        return (
          <Space direction="vertical" size={0}>
            <Typography.Text strong>{metric?.request_count ?? 0}</Typography.Text>
            <Typography.Text type="secondary" style={{ fontSize: 11 }}>
              {last}
            </Typography.Text>
          </Space>
        );
      },
    },
    {
      title: "健康",
      width: 110,
      render: (_, svc) => {
        const metric = metricsById.get(svc.id);
        const total = metric?.request_count ?? 0;
        const errorRate = total > 0 ? ((metric?.status_5xx ?? 0) / total) * 100 : 0;
        return (
          <Space direction="vertical" size={0}>
            <Typography.Text>{formatMs(metric?.avg_request_time)}</Typography.Text>
            <Typography.Text type={errorRate > 0 ? "danger" : "secondary"} style={{ fontSize: 11 }}>
              5xx {formatPercent(errorRate)}
            </Typography.Text>
          </Space>
        );
      },
    },
    {
      title: "静态目录",
      dataIndex: "static_root",
      width: 80,
      ellipsis: true,
      render: (v: string) => <span className="mono proxy-static-root">{v}</span>,
    },
    {
      title: "操作",
      width: 120,
      render: (_: unknown, svc) => (
        <Space size={4}>
          <Tooltip title="查看日志">
            <Button
              size="small"
              icon={<FileTextOutlined />}
              onClick={() => void openLogs({ serviceId: svc.id, title: `${svc.name} · 代理日志` })}
            />
          </Tooltip>
          <Tooltip title="编辑">
            <Button size="small" icon={<EditOutlined />} onClick={() => openEditService(svc)} />
          </Tooltip>
          <Popconfirm
            title="删除该 Service?"
            okText="删除"
            cancelText="取消"
            onConfirm={() => deleteService(svc.id)}
          >
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const personColumns: TableProps<ProxyPerson>["columns"] = [
    { title: "名称", dataIndex: "name", width: 140, render: (v: string) => <Typography.Text strong>{v}</Typography.Text> },
    { title: "后端地址", dataIndex: "target_url", render: (v: string) => <span className="mono proxy-target">{v}</span> },
    { title: "备注", dataIndex: "remark", render: (v: string) => v || <Typography.Text type="secondary">-</Typography.Text> },
    {
      title: "操作",
      width: 112,
      render: (_, person) => (
        <Space size={4}>
          <Tooltip title="编辑">
            <Button size="small" icon={<EditOutlined />} onClick={() => openEditPerson(person)} />
          </Tooltip>
          <Popconfirm title="删除该代理人员?" okText="删除" cancelText="取消" onConfirm={() => deletePerson(person.id)}>
            <Button size="small" danger icon={<DeleteOutlined />} />
          </Popconfirm>
        </Space>
      ),
    },
  ];

  const logColumns: TableProps<ProxyLogEntry>["columns"] = [
    {
      title: "Service",
      dataIndex: "service_id",
      width: 110,
      ellipsis: true,
      render: (id: number) => serviceById.get(id)?.name || `#${id}`,
    },
    { title: "时间", dataIndex: "time", width: 150, render: (v: string) => formatDateTime(v) },
    { title: "来源", dataIndex: "remote_addr", width: 110, ellipsis: true, render: (v: string) => <span className="mono">{v}</span> },
    { title: "方法", dataIndex: "method", width: 70, render: (v: string) => <Tag>{v || "-"}</Tag> },
    { title: "路径", dataIndex: "uri", ellipsis: true, render: (v: string) => <span className="mono proxy-log-uri">{v}</span> },
    { title: "状态", dataIndex: "status", width: 70, render: (v: number) => <Tag color={statusColor(v)}>{v || "-"}</Tag> },
    { title: "耗时", dataIndex: "request_time", width: 76, render: (v: number) => (v ? `${Math.round(v * 1000)} ms` : "-") },
    { title: "上游", dataIndex: "upstream_addr", width: 130, ellipsis: true, render: (v: string) => <span className="mono">{v || "-"}</span> },
  ];

  return (
    <div className="proxy-page">
      <div className="proxy-head">
        <div className="proxy-head__title">
          <ApiOutlined />
          <span>前端代理</span>
        </div>
        <Space wrap>
          <Button icon={<TeamOutlined />} onClick={() => setPeopleManagerOpen(true)}>
            代理人员
          </Button>
          <Button icon={<OrderedListOutlined />} onClick={() => void loadDefaultServices()}>
            默认配置服务
          </Button>
          <Button icon={<CodeOutlined />} onClick={() => void openConfigPreview()}>
            配置校验
          </Button>
          <Tooltip title="刷新状态">
            <Button
              icon={<SyncOutlined spin={nginxAction === "refresh"} />}
              onClick={() => void runNginx("refresh")}
              loading={nginxAction === "refresh"}
            />
          </Tooltip>
          <Button
            className="btn-outline-gradient"
            icon={<PlayCircleOutlined />}
            loading={nginxAction === "start"}
            onClick={() => void runNginx("start")}
          >
            启动 Nginx
          </Button>
          <Button
            type="primary"
            className="btn-primary-gradient"
            icon={<ReloadOutlined spin={nginxAction === "auto"} />}
            loading={nginxAction === "reload" || nginxAction === "auto"}
            onClick={() => void runNginx("reload")}
          >
            重载配置
          </Button>
        </Space>
      </div>

      <div className="proxy-status-grid">
        <StatusCard
          icon={<PlayCircleOutlined />}
          label="Nginx 状态"
          value={nginx?.running ? "运行中" : "未运行"}
          accent={nginx?.running ? "green" : "red"}
          sub={nginx?.message || (nginx?.pid ? `PID ${nginx.pid}` : "未检测到 DevTool 管理的进程")}
        />
        <StatusCard
          icon={<FieldTimeOutlined />}
          label="运行时长"
          value={nginx?.running ? formatDuration(nginx.uptime_seconds) : "-"}
          accent="blue"
          sub={nginx?.started_at ? `启动于 ${formatDateTime(nginx.started_at)}` : "启动后自动记录"}
        />
        <StatusCard
          icon={<ProfileOutlined />}
          label="Service"
          value={`${nginx?.enabled_service_count ?? services.filter((s) => s.enabled).length}/${nginx?.service_count ?? services.length}`}
          accent="cyan"
          sub="启用 / 全部"
        />
        <StatusCard
          icon={<BarChartOutlined />}
          label="代理次数"
          value={String(totalRequests)}
          accent="purple"
          sub="来自 Nginx access log"
        />
        <StatusCard
          icon={<HistoryOutlined />}
          label="配置文件"
          value={nginx?.config_path ? "devtool-nginx.conf" : "-"}
          accent="amber"
          sub={nginx?.config_path || "未找到 Nginx"}
        />
      </div>

      <div className="proxy-sections">
        <div className="proxy-panel">
          <div className="proxy-panel__head">
            <Typography.Title level={4} style={{ margin: 0 }}>
              Proxy Service
            </Typography.Title>
            <Space>
              <Tooltip title="Swagger 文档路径设置">
                <Button icon={<SettingOutlined />} onClick={() => setSwaggerModalOpen(true)} />
              </Tooltip>
              <Button className="btn-primary-gradient" icon={<PlusOutlined />} onClick={openCreateService}>
                新增 Service
              </Button>
            </Space>
          </div>
          <Table<ProxyService>
            rowKey="id"
            loading={loading}
            dataSource={services}
            columns={serviceColumns}
            pagination={false}
            locale={{ emptyText: <Empty description="暂无 Service" /> }}
          />
              </div>

        <ProxyCharts
          stats={stats}
          range={statsRange}
          loading={statsLoading}
          onRangeChange={setStatsRange}
          onRefresh={loadStats}
          onDrilldown={(filters) => void openLogs(filters)}
        />
      </div>

      <Modal
        title={editingService ? "编辑 Service" : "新增 Service"}
        open={serviceModalOpen}
        onCancel={() => setServiceModalOpen(false)}
        onOk={() => serviceForm.submit()}
        confirmLoading={serviceSaving}
        okText="保存"
        cancelText="取消"
        destroyOnHidden
        width={820}
      >
        <Form form={serviceForm} layout="vertical" onFinish={saveService} initialValues={DEFAULT_SERVICE}>
          <div className="proxy-form-grid">
            <Form.Item name="name" label="Service 名称" rules={[{ required: true, message: "请填写名称" }]}>
              <Input placeholder="默认代理 9100" />
            </Form.Item>
            <Form.Item
              name="listen_port"
              label="监听端口"
              validateTrigger="onBlur"
              rules={[
                { required: true, message: "请填写端口" },
                { validator: validateListenPort },
              ]}
            >
              <InputNumber min={1} max={65535} style={{ width: "100%" }} />
            </Form.Item>
            <Form.Item name="enabled" label="启用" valuePropName="checked">
              <Switch />
            </Form.Item>
          </div>

          <div className="proxy-form-grid proxy-form-grid--paths">
            <Form.Item name="path_prefix" label="入口路径" rules={[{ required: true, message: "请填写入口路径" }]}>
              <Input placeholder="/api" style={{ fontFamily: MONO }} />
            </Form.Item>
            <Form.Item name="forward_path" label="转发路径" rules={[{ required: true, message: "请填写转发路径" }]}>
              <Input placeholder="/ 或 /api" style={{ fontFamily: MONO }} />
            </Form.Item>
          </div>

          <Form.Item name="selected_person_id" label="快速切换人员">
            <Select
              allowClear
              placeholder="选择人员后自动填入后端地址"
              options={peopleOptions}
              onChange={(id) => {
                const person = people.find((p) => p.id === id);
                if (person) serviceForm.setFieldValue("target_url", person.target_url);
              }}
            />
          </Form.Item>
          <Form.Item name="target_url" label="后端服务地址" rules={[{ required: true, message: "请填写后端地址" }]}>
            <Input placeholder="http://127.0.0.1:8888" style={{ fontFamily: MONO }} />
          </Form.Item>
          <Form.Item name="static_root" label="静态 HTML 目录" rules={[{ required: true, message: "请填写静态目录" }]}>
            <Input
              placeholder="html 或 D:/workspace/dist"
              style={{ fontFamily: MONO }}
              addonAfter={
                <Tooltip title="选择目录">
                  <Button type="text" size="small" icon={<FolderOpenOutlined />} onClick={openDirPicker} />
                </Tooltip>
              }
            />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="代理人员管理"
        open={peopleManagerOpen}
        onCancel={() => setPeopleManagerOpen(false)}
        footer={null}
        width={860}
        destroyOnHidden
      >
        <div className="proxy-panel__head">
          <Typography.Text type="secondary">这套人员只用于前端代理,与联调登记人员完全独立。</Typography.Text>
          <Button className="btn-primary-gradient" icon={<PlusOutlined />} onClick={openCreatePerson}>
            添加人员
          </Button>
        </div>
        <Table<ProxyPerson>
          rowKey="id"
          dataSource={people}
          columns={personColumns}
          pagination={false}
          locale={{ emptyText: <Empty description="暂无代理人员" /> }}
          scroll={{ x: 760 }}
        />
      </Modal>

      <Modal
        title={editingPerson ? "编辑代理人员" : "添加代理人员"}
        open={personModalOpen}
        onCancel={() => setPersonModalOpen(false)}
        onOk={() => personForm.submit()}
        confirmLoading={personSaving}
        okText="保存"
        cancelText="取消"
        destroyOnHidden
        width={620}
      >
        <Form form={personForm} layout="vertical" onFinish={savePerson}>
          <Form.Item name="name" label="名称" rules={[{ required: true, message: "请填写名称" }]}>
            <Input placeholder="张三" />
          </Form.Item>
          <Form.Item name="target_url" label="后端地址" rules={[{ required: true, message: "请填写后端地址" }]}>
            <Input placeholder="http://127.0.0.1:8888" style={{ fontFamily: MONO }} />
          </Form.Item>
          <Form.Item name="remark" label="备注">
            <Input placeholder="本地 / 测试环境 / 分支名" />
          </Form.Item>
        </Form>
      </Modal>

      <Modal
        title="Nginx 配置预览"
        open={configOpen}
        onCancel={() => setConfigOpen(false)}
        footer={
          <Space>
            <Button loading={configLoading} onClick={() => void openConfigPreview()}>
              刷新预览
            </Button>
            <Button type="primary" loading={configTesting} onClick={() => void testConfig()}>
              校验配置
            </Button>
            <Button onClick={() => setConfigOpen(false)}>关闭</Button>
          </Space>
        }
        width={1040}
      >
        <Space direction="vertical" size={12} style={{ width: "100%" }}>
          <Typography.Text type="secondary" className="mono">
            {configPath || "devtool-nginx.conf"}
          </Typography.Text>
          {configCheck && (
            <Alert
              type={configCheck.ok ? "success" : "error"}
              showIcon
              message={configCheck.ok ? "配置校验通过" : "配置校验未通过"}
              description={<pre className="proxy-code-block proxy-code-block--small">{configCheck.output || "-"}</pre>}
            />
          )}
          <pre className="proxy-code-block proxy-config-preview">
            {configLoading ? "加载中..." : configText || "暂无配置"}
          </pre>
        </Space>
      </Modal>

      <Modal
        title="默认配置服务"
        open={defaultOpen}
        onCancel={() => setDefaultOpen(false)}
        footer={<Button onClick={() => setDefaultOpen(false)}>关闭</Button>}
        width={820}
      >
        <List
          loading={defaultLoading}
          dataSource={defaultServices}
          locale={{ emptyText: "默认 nginx.conf 中没有启用的 server,端口不会被默认配置占用。" }}
          renderItem={(item) => (
            <List.Item>
              <List.Item.Meta
                title={`line ${item.line} · listen ${item.listen.join(", ") || "-"}`}
                description={<pre className="proxy-code-block">{item.snippet}</pre>}
              />
            </List.Item>
          )}
        />
      </Modal>

      <Modal
        title={logTitle}
        open={logOpen}
        onCancel={() => setLogOpen(false)}
        footer={
          <Space>
            <Typography.Text type="secondary">仅查询最近 7 天</Typography.Text>
            {logTruncated && <Typography.Text type="secondary">日志较大,仅读取最近一段。</Typography.Text>}
            <Button disabled={logNextOffset < 0} loading={logLoading} onClick={() => void loadMoreLogs()}>
              加载更多
            </Button>
            <Button onClick={() => setLogOpen(false)}>关闭</Button>
          </Space>
        }
        width={1120}
      >
        <div className="proxy-log-filters">
          <Select
            allowClear
            placeholder="Service"
            value={logFilters.serviceId ?? undefined}
            options={serviceOptions}
            style={{ width: 180 }}
            onChange={(serviceId) => void updateLogFilters({ serviceId })}
          />
          <Select
            allowClear
            placeholder="人员"
            value={logFilters.personId ?? undefined}
            options={peopleOptions}
            style={{ width: 140 }}
            onChange={(personId) => void updateLogFilters({ personId, targetUrl: undefined })}
          />
          <Select
            allowClear
            placeholder="Method"
            value={logFilters.method}
            options={["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"].map((v) => ({ value: v, label: v }))}
            style={{ width: 120 }}
            onChange={(method) => void updateLogFilters({ method })}
          />
          <Select
            allowClear
            placeholder="状态"
            value={logFilters.status}
            options={["2xx", "3xx", "4xx", "5xx"].map((v) => ({ value: v, label: v }))}
            style={{ width: 110 }}
            onChange={(status) => void updateLogFilters({ status })}
          />
          <Input.Search
            allowClear
            placeholder="路径 / 来源 / 上游"
            value={logFilters.q}
            onChange={(e) => setLogFilters((prev) => ({ ...prev, q: e.target.value }))}
            onSearch={(q) => void updateLogFilters({ q })}
            style={{ minWidth: 220, flex: 1 }}
          />
          <Button onClick={() => void updateLogFilters({ serviceId: undefined, personId: undefined, targetUrl: undefined, method: undefined, status: undefined, q: undefined })}>
            清空
          </Button>
        </div>
        <Table<ProxyLogEntry>
          rowKey={(r, idx) => `${r.time}-${r.uri}-${idx}`}
          loading={logLoading && logEntries.length === 0}
          dataSource={logEntries}
          columns={logColumns}
          pagination={false}
          scroll={{ y: 460 }}
          locale={{ emptyText: "暂无代理日志" }}
        />
      </Modal>

      <Modal
        title="选择静态目录"
        open={dirOpen}
        onCancel={() => setDirOpen(false)}
        onOk={() => {
          if (dirList?.path) serviceForm.setFieldValue("static_root", dirList.path);
          setDirOpen(false);
        }}
        okButtonProps={{ disabled: !dirList?.path }}
        okText="选择当前目录"
        cancelText="取消"
        width={760}
        destroyOnHidden
      >
        <Space direction="vertical" style={{ width: "100%" }} size={12}>
          <Input.Search
            value={dirPath}
            onChange={(e) => setDirPath(e.target.value)}
            onSearch={(v) => void loadDir(v)}
            enterButton="打开"
            style={{ fontFamily: MONO }}
          />
          <Space wrap>
            {dirList?.parent && (
              <Button icon={<ArrowUpOutlined />} onClick={() => void loadDir(dirList.parent)}>
                上一级
              </Button>
            )}
            {dirList?.roots.map((r) => (
              <Button key={r.path} onClick={() => void loadDir(r.path)}>
                {r.name}
              </Button>
            ))}
          </Space>
          <List
            className="proxy-dir-list"
            loading={dirLoading}
            bordered
            dataSource={dirList?.entries ?? []}
            locale={{ emptyText: "没有可进入的子目录" }}
            renderItem={(item) => (
              <List.Item className="proxy-dir-list__item" onClick={() => void loadDir(item.path)}>
                <FolderOpenOutlined />
                <span className="mono">{item.name}</span>
              </List.Item>
            )}
          />
        </Space>
      </Modal>

      <Modal
        title="Swagger 文档路径"
        open={swaggerModalOpen}
        onCancel={() => setSwaggerModalOpen(false)}
        onOk={() => void saveSwaggerPath(swaggerPath)}
        okText="保存"
        cancelText="取消"
        confirmLoading={swaggerSaving}
        width={480}
        destroyOnHidden
      >
        <Form layout="vertical" style={{ marginTop: 16 }}>
          <Form.Item
            label={
              <LabelWithHelp
                label="文档路径"
                help={
                  <>
                    <div>代理服务表中"目标后端"列的 Swagger 按钮会拼接到 IP:port 后面。</div>
                    <div style={{ marginTop: 6, color: "#94A3B8" }}>
                      默认 "/api/doc.html"，可改为 "/swagger"、"/docs" 等。留空则不显示 Swagger 按钮。
                    </div>
                  </>
                }
              />
            }
          >
            <Input
              placeholder="如 /api/doc.html(默认)"
              value={swaggerPath}
              onChange={(e) => setSwaggerPath(e.target.value)}
              style={{ fontFamily: MONO }}
            />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}

function LabelWithHelp({ label, help }: { label: string; help: ReactNode }) {
  return (
    <span>
      {label}
      <Popover content={<div style={{ maxWidth: 280, fontSize: 12, lineHeight: 1.7 }}>{help}</div>} trigger={["hover", "click"]}>
        <QuestionCircleOutlined style={{ marginLeft: 6, color: "#94A3B8", cursor: "help" }} />
      </Popover>
    </span>
  );
}

function StatusCard({
  icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  sub: string;
  accent: "green" | "red" | "blue" | "cyan" | "purple" | "amber";
}) {
  return (
    <div className={`proxy-status-card proxy-status-card--${accent}`}>
      <div className="proxy-status-card__icon">{icon}</div>
      <div className="proxy-status-card__body">
        <span className="proxy-status-card__label">{label}</span>
        <strong className="proxy-status-card__value">{value}</strong>
        <span className="proxy-status-card__sub" title={sub}>
          {sub}
        </span>
      </div>
    </div>
  );
}

function ProxyCharts({
  stats,
  range,
  loading,
  onRangeChange,
  onRefresh,
  onDrilldown,
}: {
  stats: ProxyStats | null;
  range: StatsRange;
  loading: boolean;
  onRangeChange: (range: StatsRange) => void;
  onRefresh: () => void;
  onDrilldown: (filters: LogFilterState) => void;
}) {
  const buckets = stats?.buckets ?? [];
  const people = stats?.people ?? [];
  const services = (stats?.services ?? []).slice(0, 12);
  const methods = stats?.methods ?? [];
  const statuses = stats?.statuses ?? [];
  const hourLabels = buckets.map((b) => formatBucketTime(b.time, range));
  const hourlyCounts = buckets.map((b) => b.count);
  const personBars = people.slice(0, 10).reverse();
  const serviceBars = services.slice().reverse();
  const total = stats?.total ?? 0;

  const trendOption: EChartsOption = {
    color: ["#0891B2", "#6366F1"],
    tooltip: chartTooltip("axis"),
    legend: { top: 0, textStyle: chartTextStyle },
    grid: chartGrid,
    xAxis: {
      type: "category",
      data: hourLabels,
      boundaryGap: true,
      axisLabel: { ...chartTextStyle, interval: 2 },
      axisLine: { lineStyle: { color: "#CBD5E1" } },
      axisTick: { show: false },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#E2E8F0" } },
      axisLabel: chartTextStyle,
    },
    series: [
      {
        name: "柱状",
        type: "bar",
        data: hourlyCounts,
        barMaxWidth: 18,
        itemStyle: { borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "折线",
        type: "line",
        data: hourlyCounts,
        smooth: true,
        symbolSize: 6,
        lineStyle: { width: 3 },
        areaStyle: { opacity: 0.08 },
      },
    ],
  };

  const peopleBarOption: EChartsOption = {
    color: ["#0EA5E9"],
    tooltip: {
      ...chartTooltip("axis"),
      axisPointer: { type: "shadow" },
      formatter: (params: unknown) => {
        const item = Array.isArray(params) ? params[0] : params;
        const data = (item as { data?: { value?: number; target_url?: string }; name?: string }).data;
        const name = (item as { name?: string }).name ?? "";
        return `${name}<br/>代理次数: ${data?.value ?? 0}<br/>后端地址: ${data?.target_url || "-"}`;
      },
    },
    grid: { left: 96, right: 28, top: 20, bottom: 28 },
    xAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#E2E8F0" } },
      axisLabel: chartTextStyle,
    },
    yAxis: {
      type: "category",
      data: personBars.map((p) => p.name),
      axisLabel: { ...chartTextStyle, overflow: "truncate", width: 82 },
      axisLine: { lineStyle: { color: "#CBD5E1" } },
      axisTick: { show: false },
    },
    series: [
      {
        name: "代理次数",
        type: "bar",
        data: personBars.map((p) => ({ value: p.count, person_id: p.person_id, target_url: p.target_url, name: p.name })),
        label: { show: true, position: "right", color: "#0F172A" },
        itemStyle: { borderRadius: [0, 6, 6, 0] },
      },
    ],
  };

  const peoplePieOption: EChartsOption = {
    color: ["#0891B2", "#6366F1", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#14B8A6", "#64748B"],
    tooltip: chartTooltip("item"),
    legend: {
      orient: "vertical",
      right: 4,
      top: "middle",
      textStyle: chartTextStyle,
      type: "scroll",
    },
    series: [
      {
        name: "人员占比",
        type: "pie",
        radius: ["48%", "72%"],
        center: ["38%", "52%"],
        avoidLabelOverlap: true,
        label: { formatter: "{b}\n{d}%", color: "#0F172A" },
        labelLine: { length: 10, length2: 8 },
        data: people.map((p) => ({ name: p.name, value: p.count, person_id: p.person_id, target_url: p.target_url })),
      },
    ],
  };

  const serviceOption: EChartsOption = {
    color: ["#6366F1"],
    tooltip: chartTooltip("axis"),
    grid: { left: 112, right: 28, top: 20, bottom: 28 },
    xAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#E2E8F0" } },
      axisLabel: chartTextStyle,
    },
    yAxis: {
      type: "category",
      data: serviceBars.map((s) => s.name),
      axisLabel: { ...chartTextStyle, overflow: "truncate", width: 98 },
      axisLine: { lineStyle: { color: "#CBD5E1" } },
      axisTick: { show: false },
    },
    series: [
      {
        name: "代理次数",
        type: "bar",
        data: serviceBars.map((s) => ({ value: s.count, service_id: s.service_id, name: s.name })),
        label: { show: true, position: "right", color: "#0F172A" },
        itemStyle: { borderRadius: [0, 6, 6, 0] },
      },
    ],
  };

  const statusOption: EChartsOption = {
    color: ["#10B981", "#0EA5E9", "#F59E0B", "#EF4444", "#64748B"],
    tooltip: chartTooltip("item"),
    legend: { bottom: 0, textStyle: chartTextStyle },
    series: [
      {
        name: "状态码",
        type: "pie",
        radius: ["45%", "68%"],
        center: ["50%", "45%"],
        label: { formatter: "{b}: {c}", color: "#0F172A" },
        data: statuses.map((s) => ({ name: s.status, value: s.count, status: s.status })),
      },
    ],
  };

  const methodOption: EChartsOption = {
    color: ["#14B8A6"],
    tooltip: chartTooltip("axis"),
    grid: chartGrid,
    xAxis: {
      type: "category",
      data: methods.map((m) => m.method),
      axisLabel: chartTextStyle,
      axisLine: { lineStyle: { color: "#CBD5E1" } },
      axisTick: { show: false },
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      splitLine: { lineStyle: { color: "#E2E8F0" } },
      axisLabel: chartTextStyle,
    },
    series: [
      {
        name: "代理次数",
        type: "bar",
        data: methods.map((m) => ({ value: m.count, method: m.method })),
        barMaxWidth: 42,
        itemStyle: { borderRadius: [6, 6, 0, 0] },
      },
    ],
  };

  return (
    <div className="proxy-chart-page">
      <div className="proxy-panel__head">
        <Typography.Title level={4} style={{ margin: 0 }}>
          代理图表
        </Typography.Title>
        <Space wrap>
          <Segmented
            size="small"
            value={range}
            options={[
              { label: "1 小时", value: "1h" },
              { label: "6 小时", value: "6h" },
              { label: "24 小时", value: "24h" },
              { label: "7 天", value: "7d" },
            ]}
            onChange={(v) => onRangeChange(v as StatsRange)}
          />
          <Button icon={<ReloadOutlined spin={loading} />} loading={loading} onClick={onRefresh}>
            刷新图表
          </Button>
        </Space>
      </div>
      <div className="proxy-chart-grid">
        <ChartPanel title={`${rangeTitle(range)}趋势`} icon={<LineChartOutlined />} option={trendOption} loading={loading} empty={!loading && total === 0} />
        <ChartPanel
          title="后端人员代理量"
          icon={<BarChartOutlined />}
          option={peopleBarOption}
          loading={loading}
          empty={!loading && people.length === 0}
          onChartClick={(params) => {
            const data = chartData(params);
            onDrilldown({
              personId: data.person_id,
              targetUrl: data.person_id ? undefined : data.target_url,
              title: `${data.name || params.name} · 代理日志`,
            });
          }}
        />
        <ChartPanel
          title="后端人员占比"
          icon={<PieChartOutlined />}
          option={peoplePieOption}
          loading={loading}
          empty={!loading && people.length === 0}
          onChartClick={(params) => {
            const data = chartData(params);
            onDrilldown({
              personId: data.person_id,
              targetUrl: data.person_id ? undefined : data.target_url,
              title: `${data.name || params.name} · 代理日志`,
            });
          }}
        />
        <ChartPanel
          title="Service 请求排行"
          icon={<BarChartOutlined />}
          option={serviceOption}
          loading={loading}
          empty={!loading && services.length === 0}
          onChartClick={(params) => {
            const data = chartData(params);
            onDrilldown({ serviceId: data.service_id, title: `${data.name || params.name} · 代理日志` });
          }}
        />
        <ChartPanel
          title="状态码分布"
          icon={<PieChartOutlined />}
          option={statusOption}
          loading={loading}
          empty={!loading && statuses.length === 0}
          onChartClick={(params) => {
            const data = chartData(params);
            onDrilldown({ status: data.status || params.name, title: `${data.status || params.name} · 代理日志` });
          }}
        />
        <ChartPanel
          title="Method 分布"
          icon={<BarChartOutlined />}
          option={methodOption}
          loading={loading}
          empty={!loading && methods.length === 0}
          onChartClick={(params) => {
            const data = chartData(params);
            onDrilldown({ method: data.method || params.name, title: `${data.method || params.name} · 代理日志` });
          }}
        />
      </div>
    </div>
  );
}

const chartTextStyle = {
  color: "#64748B",
  fontFamily: MONO,
  fontSize: 11,
};

const chartGrid = {
  left: 42,
  right: 24,
  top: 44,
  bottom: 34,
};

function chartTooltip(trigger: "axis" | "item") {
  return {
    trigger,
    confine: true,
    backgroundColor: "rgba(15, 23, 42, 0.94)",
    borderColor: "transparent",
    textStyle: { color: "#fff", fontSize: 12 },
  };
}

function ChartPanel({
  title,
  icon,
  option,
  loading,
  empty,
  onChartClick,
}: {
  title: string;
  icon: ReactNode;
  option: EChartsOption;
  loading: boolean;
  empty: boolean;
  onChartClick?: (params: ChartClickParams) => void;
}) {
  return (
    <div className="proxy-chart-panel">
      <div className="proxy-chart-title">
        {icon}
        <span>{title}</span>
      </div>
      <div className="proxy-chart-body">
        {empty ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="暂无代理请求" />
        ) : (
          <EChart option={option} loading={loading} onChartClick={onChartClick} />
        )}
      </div>
    </div>
  );
}

interface ChartClickParams {
  name?: string;
  data?: Record<string, unknown>;
}

function EChart({
  option,
  loading,
  onChartClick,
}: {
  option: EChartsOption;
  loading: boolean;
  onChartClick?: (params: ChartClickParams) => void;
}) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<ReturnType<typeof echarts.init> | null>(null);

  useEffect(() => {
    if (!elRef.current) return;
    const el = elRef.current;
    const chart = echarts.init(el);
    chartRef.current = chart;
    const resize = () => chart.resize();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(resize);
    observer?.observe(el);
    window.addEventListener("resize", resize);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
      chart.dispose();
      chartRef.current = null;
    };
  }, []);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setOption(option, true);
    if (loading) {
      chart.showLoading("default", { text: "加载中" });
    } else {
      chart.hideLoading();
    }
  }, [loading, option]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !onChartClick) return;
    const handler = (params: unknown) => onChartClick(params as ChartClickParams);
    chart.on("click", handler);
    return () => {
      chart.off("click", handler);
    };
  }, [onChartClick]);

  return <div ref={elRef} className="proxy-chart-canvas" />;
}

function chartData(params: ChartClickParams) {
  return (params.data ?? {}) as {
    name?: string;
    service_id?: number;
    person_id?: number | null;
    target_url?: string;
    method?: string;
    status?: string;
  };
}

function nextListenPort(services: ProxyService[]) {
  const used = new Set(services.map((s) => s.listen_port));
  let port = 9100;
  while (used.has(port) && port < 65535) port += 1;
  return port;
}

function formatDuration(seconds?: number) {
  if (!seconds || seconds < 0) return "0 秒";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d} 天 ${h} 小时`;
  if (h > 0) return `${h} 小时 ${m} 分`;
  if (m > 0) return `${m} 分钟`;
  return `${Math.floor(seconds)} 秒`;
}

function rangeTitle(range: StatsRange) {
  if (range === "1h") return "最近 1 小时";
  if (range === "6h") return "最近 6 小时";
  if (range === "7d") return "最近 7 天";
  return "最近 24 小时";
}

function sinceDaysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function formatDateTime(v?: string) {
  if (!v) return "-";
  const t = Date.parse(v);
  if (Number.isNaN(t)) return v;
  return new Date(t).toLocaleString();
}

function formatMs(seconds?: number) {
  if (!seconds || seconds <= 0) return "-";
  return `${Math.round(seconds * 1000)} ms`;
}

function formatPercent(value: number) {
  if (!Number.isFinite(value) || value <= 0) return "0%";
  if (value < 1) return `${value.toFixed(1)}%`;
  return `${Math.round(value)}%`;
}

function formatBucketTime(v: string, range: StatsRange) {
  const t = Date.parse(v);
  if (Number.isNaN(t)) return v;
  const d = new Date(t);
  if (range === "7d") {
    return `${d.getMonth() + 1}/${d.getDate()} ${d.toLocaleTimeString([], { hour: "2-digit" })}`;
  }
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function statusColor(status: number) {
  if (status >= 500) return "red";
  if (status >= 400) return "orange";
  if (status >= 300) return "blue";
  if (status >= 200) return "green";
  return "default";
}
