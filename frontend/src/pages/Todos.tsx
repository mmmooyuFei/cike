import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { useViewMode, ViewToggle } from "../components";
import type { AppContextValue, RecordItem } from "../types";

type Filter = "all" | "today" | "overdue" | "done";
type SortMode = "date" | "status";

const FILTER_LABEL: Record<Filter, string> = { all: "全部", today: "今天", overdue: "逾期", done: "已完成" };

const SORT_KEY = "cike_todo_sort";

const SORT_OPTIONS: { key: SortMode; label: string; hint: string }[] = [
  { key: "date", label: "日期倒序", hint: "截止日期晚的在前，没设截止的排最后" },
  { key: "status", label: "状态倒序", hint: "未完成的在前、已完成的在后，同组内仍按日期倒序" },
];

function todayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** 排序偏好存在本地：这是列表的显示习惯，不该每次都重设。 */
function useTodoSort(): [SortMode, (mode: SortMode) => void] {
  const [mode, setMode] = useState<SortMode>(() => {
    try {
      return localStorage.getItem(SORT_KEY) === "status" ? "status" : "date";
    } catch {
      return "date";
    }
  });
  const update = (next: SortMode) => {
    setMode(next);
    try {
      localStorage.setItem(SORT_KEY, next);
    } catch {
      /* 隐私模式下写不了就算了，只影响本次 */
    }
  };
  return [mode, update];
}

function dueOf(item: RecordItem): string {
  return item.due_date ? String(item.due_date).slice(0, 10) : "";
}

/** 日期倒序：截止日期晚的在前，没设截止的始终压到最后；同一天按记录 id 新的在前。 */
function byDateDesc(a: RecordItem, b: RecordItem): number {
  const left = dueOf(a);
  const right = dueOf(b);
  if (left !== right) {
    if (!left) return 1;
    if (!right) return -1;
    return left < right ? 1 : -1;
  }
  return Number(b.id ?? 0) - Number(a.id ?? 0);
}

/** 状态倒序：未完成在前、已完成在后；同组内沿用日期倒序，切换时只有分组变、顺序不乱。 */
function byStatusDesc(a: RecordItem, b: RecordItem): number {
  const left = a.status === "done" ? 1 : 0;
  const right = b.status === "done" ? 1 : 0;
  if (left !== right) return left - right;
  return byDateDesc(a, b);
}

export function Todos({ ctx }: { ctx: AppContextValue }) {
  const [items, setItems] = useState<RecordItem[]>([]);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<number | null>(null);
  const [view, setView] = useViewMode();
  const [sort, setSort] = useTodoSort();

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.get<{ items: RecordItem[] }>("/data/todos");
      setItems(data.items);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.refreshKey]);

  const counts = {
    all: items.length,
    today: items.filter((item) => item.status !== "done" && item.due_date === todayIso()).length,
    overdue: items.filter((item) => item.status !== "done" && item.due_date && String(item.due_date) < todayIso()).length,
    done: items.filter((item) => item.status === "done").length,
  };

  const text = query.trim().toLowerCase();
  const searched = text
    ? items.filter((item) =>
        [item.title, item.note, item.category, item.priority, item.due_date]
          .some((value) => String(value ?? "").toLowerCase().includes(text)),
      )
    : items;

  const visible = searched.filter((item) => {
    const done = item.status === "done";
    if (filter === "all") return true;
    if (filter === "done") return done;
    if (done) return false;
    if (filter === "today") return item.due_date === todayIso();
    if (filter === "overdue") return Boolean(item.due_date && String(item.due_date) < todayIso());
    return true;
  });

  // 排序在筛选之后做：切筛选时顺序不变，只是列表内容变。
  const sorted = [...visible].sort(sort === "status" ? byStatusDesc : byDateDesc);

  const toggle = async (item: RecordItem) => {
    if (busyId !== null) return;
    const done = item.status === "done";
    setBusyId(Number(item.id));
    try {
      await api.post(`/data/todos/${item.id}/toggle`, { done: !done });
      ctx.toast(done ? "已恢复为未完成" : "已完成");
      ctx.refresh();
    } catch (err) {
      ctx.toast(errorText(err));
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (item: RecordItem) => {
    try {
      await api.del(`/data/todos/${item.id}`);
      setItems((current) => current.filter((row) => row.id !== item.id));
      ctx.toast(`已删除「${String(item.title)}」`, {
        label: "撤销",
        run: async () => {
          try {
            await api.post(`/data/todos/${item.id}/restore`);
            ctx.toast("已恢复");
            ctx.refresh();
          } catch (err) {
            ctx.toast(errorText(err));
          }
        },
      });
    } catch (err) {
      ctx.toast(errorText(err));
    }
  };

  return (
    <div className="todos-page">
      <div className="toolbar todos-toolbar">
        <div className="chips">
          {(Object.keys(FILTER_LABEL) as Filter[]).map((key) => (
            <button type="button" key={key} className={`chip ${filter === key ? "on" : ""}`} onClick={() => setFilter(key)}>
              {FILTER_LABEL[key]} {counts[key]}
            </button>
          ))}
        </div>
        <div className="toolbar-right">
          <div className="sort-group">
            <span className="sort-label">排序</span>
            <div className="view-toggle" role="group" aria-label="切换排序方式">
              {SORT_OPTIONS.map((option) => (
                <button
                  type="button"
                  key={option.key}
                  className={sort === option.key ? "on" : ""}
                  aria-pressed={sort === option.key}
                  title={option.hint}
                  onClick={() => setSort(option.key)}
                >
                  <span>{option.label}</span>
                </button>
              ))}
            </div>
          </div>
          <ViewToggle mode={view} onChange={setView} />
          <input
            type="search"
            value={query}
            placeholder="搜索标题、备注、分类…"
            aria-label="搜索短期待办"
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="button" className="primary" onClick={() => ctx.openForm("todos")}>
            ＋ 新增
          </button>
        </div>
      </div>

      {loading ? (
        view === "cards" ? (
          <div className="list-grid">
            {Array.from({ length: 8 }).map((_, index) => (
              <div className="skeleton card-skeleton" key={index} />
            ))}
          </div>
        ) : (
          <div className="stack">
            {Array.from({ length: 6 }).map((_, index) => (
              <div className="skeleton row-skeleton" key={index} />
            ))}
          </div>
        )
      ) : error ? (
        <div className="panel empty">
          <b>读取失败</b>
          <p>{error}</p>
          <button type="button" className="primary" onClick={() => void load()}>
            重试
          </button>
        </div>
      ) : visible.length === 0 ? (
        <div className="panel empty">
          <b>{text ? "没有匹配的短期待办" : filter === "done" ? "还没有完成的事" : "这个筛选下没有短期待办"}</b>
          <p>{text ? "换个关键词，或清空搜索。" : "只登记明天有人问起来答不上来会出问题的那种事。"}</p>
          <div className="ex-list">
            {["确认 12 月排产计划", "回访杭州代工厂", "看完组织架构方案"].map((example) => (
              <span key={example}>{example}</span>
            ))}
          </div>
          <button type="button" className="primary" onClick={() => ctx.openForm("todos")}>
            新增短期待办
          </button>
        </div>
      ) : view === "cards" ? (
        <div className="list-grid">
          {sorted.map((item) => {
            const done = item.status === "done";
            const due = item.due_date ? String(item.due_date).slice(0, 10) : "";
            const late = !done && Boolean(due) && due < todayIso();
            const priority = String(item.priority || "P1");
            return (
              <article className={`list-card ${done ? "is-done" : ""}`} key={String(item.id)}>
                <div className="lc-top">
                  <button
                    type="button"
                    className={`check ${done ? "on" : ""}`}
                    disabled={busyId !== null}
                    onClick={() => void toggle(item)}
                    aria-label={done ? "标记为未完成" : "标记为已完成"}
                  >
                    {done ? "✓" : ""}
                  </button>
                  <div className="lc-title">{String(item.title)}</div>
                  <span className={`tag ${priority === "P0" ? "hot" : priority === "P1" ? "warn" : ""}`}>{priority}</span>
                </div>
                {item.note ? <p className="lc-note">{String(item.note)}</p> : null}
                <div className="lc-meta">
                  <span className="lc-meta-text">
                    <span>{String(item.category || "工作")}</span>
                    <i>·</i>
                    <span className={late ? "due late" : "due"}>{due || "未设截止"}</span>
                    {late ? <span className="late-flag">逾期</span> : null}
                  </span>
                  <div className="lc-actions">
                    <button type="button" className="ghost" onClick={() => ctx.openForm("todos", item)}>
                      编辑
                    </button>
                    <button type="button" className="ghost danger-text" onClick={() => void remove(item)}>
                      删除
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="stack">
          {sorted.map((item) => {
            const done = item.status === "done";
            const priority = String(item.priority || "P1");
            return (
              <div className={`panel todo ${done ? "is-done" : ""}`} key={String(item.id)}>
                <button
                  type="button"
                  className={`check ${done ? "on" : ""}`}
                  disabled={busyId !== null}
                  onClick={() => void toggle(item)}
                  aria-label={done ? "标记为未完成" : "标记为已完成"}
                >
                  {done ? "✓" : ""}
                </button>
                <div className="row-copy">
                  <div className="t">{String(item.title)}</div>
                  <div className="s">
                    {String(item.category || "工作")} · {item.due_date ? String(item.due_date) : "未设截止"}
                    {item.note ? ` · ${String(item.note)}` : ""}
                  </div>
                </div>
                <span className={`tag ${priority === "P0" ? "hot" : priority === "P1" ? "warn" : ""}`}>{priority}</span>
                <div className="row-actions">
                  <button type="button" className="ghost" onClick={() => ctx.openForm("todos", item)}>
                    编辑
                  </button>
                  <button type="button" className="ghost danger-text" onClick={() => void remove(item)}>
                    删除
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
