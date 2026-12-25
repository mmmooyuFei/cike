import { Fragment, useEffect, useState } from "react";
import { api, errorText } from "../api";
import { MODULE_LABELS, useViewMode, ViewToggle } from "../components";
import { milestoneView } from "../milestone";
import type { AppContextValue, RecordItem } from "../types";

function isoToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function monthStart(): string {
  return `${isoToday().slice(0, 7)}-01`;
}

function fmtDay(value: unknown): string {
  return value ? String(value).slice(0, 10) : "未填日期";
}

function weekdayZh(value: unknown): string {
  const raw = String(value || "").slice(0, 10);
  if (!raw) return "";
  const date = new Date(`${raw}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "";
  return ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][date.getDay()];
}

function num(value: unknown): number {
  return Number(value || 0);
}

export function ModulePage({ module, ctx }: { module: string; ctx: AppContextValue }) {
  const [items, setItems] = useState<RecordItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [account, setAccount] = useState("全部");
  const [punching, setPunching] = useState(false);
  const [view, setView] = useViewMode();

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api.get<{ items: RecordItem[] }>(`/data/${module}`);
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
  }, [module, ctx.refreshKey]);

  const remove = async (item: RecordItem) => {
    try {
      await api.del(`/data/${module}/${item.id}`);
      setItems((current) => current.filter((row) => row.id !== item.id));
      ctx.toast("已删除", {
        label: "撤销",
        run: async () => {
          try {
            await api.post(`/data/${module}/${item.id}/restore`);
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

  const punch = async (kind: "wake" | "sleep") => {
    if (punching) return;
    setPunching(true);
    try {
      const now = new Date();
      const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
      const result = await api.post<{ shifted: boolean; achieved: boolean; item?: { hours?: number } }>("/data/sleep/punch", {
        kind,
        time,
      });
      const hours = result.item?.hours;
      const detail =
        kind === "wake"
          ? `${result.achieved ? "达标" : "未达标"}${hours ? ` · 睡了 ${hours} 小时` : ""}`
          : result.shifted
            ? "已记到昨天"
            : "已记录";
      ctx.toast(`${kind === "wake" ? "起床" : "睡前"}打卡 ${time} · ${detail}`);
      ctx.refresh();
    } catch (err) {
      ctx.toast(errorText(err));
    } finally {
      setPunching(false);
    }
  };

  const header = (
    <div className="toolbar">
      <div className="muted">{loading ? "加载中…" : `共 ${items.length} 条`}</div>
      <button type="button" className="primary" onClick={() => ctx.openForm(module)}>
        ＋ {MODULE_LABELS[module]}
      </button>
    </div>
  );

  if (loading) {
    return view === "cards" ? (
      <div className="list-grid">
        {Array.from({ length: 6 }).map((_, index) => (
          <div className="skeleton card-skeleton" key={index} />
        ))}
      </div>
    ) : (
      <div className="stack">
        {Array.from({ length: 5 }).map((_, index) => (
          <div className="skeleton row-skeleton" key={index} />
        ))}
      </div>
    );
  }
  if (error) {
    return (
      <div className="panel empty">
        <b>读取失败</b>
        <p>{error}</p>
        <button type="button" className="primary" onClick={() => void load()}>
          重试
        </button>
      </div>
    );
  }

  if (module === "milestones") {
    return (
      <div>
        {header}
        {items.length === 0 ? (
          <Empty title="还没有里程碑" body="只写真正在乎的，五件起。" action={() => ctx.openForm(module)} examples={["月利润稳定过 150 万 · Q4", "体重降到 75kg 以内 · 全年"]} />
        ) : (
          <div className="cards">
            {items.map((item) => {
              const milestone = milestoneView(item.total, item.progress, item.next_step);
              return (
                <article
                  className="panel card"
                  key={String(item.id)}
                  role="button"
                  tabIndex={0}
                  onClick={() => ctx.openForm(module, item)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      ctx.openForm(module, item);
                    }
                  }}
                >
                  <div className="card-top">
                    <span className={`tag ${item.status === "已完成" ? "ok" : item.status === "已放弃" ? "warn" : ""}`}>{String(item.status || "进行中")}</span>
                    <div className="row-actions">
                      <span className="muted">{String(item.quarter || "")}</span>
                      <button
                        type="button"
                        className="ghost danger-text"
                        onClick={(event) => {
                          event.stopPropagation();
                          void remove(item);
                        }}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                  <h3 className="card-title">{String(item.title)}</h3>
                  <div className="card-meta">{String(item.metric || item.next_step || "还没有衡量标准")}</div>
                  <div className={`prog ${milestone.anchorPercent !== null ? "has-mark" : ""}`}>
                    <i style={{ width: `${Math.min(100, Math.max(0, num(item.progress)))}%` }} />
                    {milestone.anchorPercent !== null ? (
                      <span
                        className="prog-mark"
                        style={{ left: `${milestone.anchorPercent}%` }}
                        role="img"
                        aria-label={milestone.anchorTitle || "下一步进度"}
                        title={milestone.anchorTitle || undefined}
                      />
                    ) : null}
                  </div>
                  <div className="card-meta">{milestone.progressLabel || `${num(item.progress)}%`}</div>
                </article>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (module === "daily") {
    return (
      <div>
        <div className="toolbar">
          <div className="muted">{`共 ${items.length} 条`}</div>
          <div className="btn-row">
            <ViewToggle mode={view} onChange={setView} />
            <button type="button" className="primary" onClick={() => ctx.openForm(module)}>
              ＋ {MODULE_LABELS[module]}
            </button>
          </div>
        </div>
        {items.length === 0 ? (
          <Empty title="还没有每日日志" body="今天做了什么、明天打算、卡在哪。同一天只保留一条。" action={() => ctx.openForm(module)} examples={["今天谈定了排产，明天跟进样品确认", "卡点：物流报价没回，明天再催"]} />
        ) : view === "cards" ? (
          <div className="list-grid is-log">
            {items.map((item) => (
              <article
                className="list-card clickable log-card"
                key={String(item.id)}
                role="button"
                tabIndex={0}
                onClick={() => ctx.openForm(module, item)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    ctx.openForm(module, item);
                  }
                }}
              >
                <div className="lc-top">
                  <div className="lc-title">
                    {fmtDay(item.log_date)}
                    {weekdayZh(item.log_date) ? <span className="log-weekday">{weekdayZh(item.log_date)}</span> : null}
                  </div>
                  <div className="lc-actions">
                    <button
                      type="button"
                      className="ghost"
                      onClick={(event) => {
                        event.stopPropagation();
                        ctx.openForm(module, item);
                      }}
                    >
                      编辑
                    </button>
                    <button
                      type="button"
                      className="ghost danger-text"
                      onClick={(event) => {
                        event.stopPropagation();
                        void remove(item);
                      }}
                    >
                      删除
                    </button>
                  </div>
                </div>
                <p className="log-body">{String(item.content || "（没有写今日内容）")}</p>
                {item.tomorrow_plan ? (
                  <p className="log-sub">
                    <b>明天</b>
                    {String(item.tomorrow_plan)}
                  </p>
                ) : null}
                {item.blockers ? (
                  <p className="log-sub">
                    <b>卡点</b>
                    {String(item.blockers)}
                  </p>
                ) : null}
              </article>
            ))}
          </div>
        ) : (
          <div className="stack">
            {items.map((item) => (
              <article className="panel log" key={String(item.id)}>
                <div className="panel-head">
                  <h3>{fmtDay(item.log_date)}</h3>
                  <div className="row-actions">
                    <button type="button" className="ghost" onClick={() => ctx.openForm(module, item)}>
                      编辑
                    </button>
                    <button type="button" className="ghost danger-text" onClick={() => void remove(item)}>
                      删除
                    </button>
                  </div>
                </div>
                <div className="panel-body">
                  <p className="log-text">{String(item.content || "（没有写今日内容）")}</p>
                  {item.tomorrow_plan ? (
                    <p className="log-text">
                      <b>明天：</b>
                      {String(item.tomorrow_plan)}
                    </p>
                  ) : null}
                  {item.blockers ? (
                    <p className="log-text">
                      <b>卡点：</b>
                      {String(item.blockers)}
                    </p>
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (module === "sleep") {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - 6);
    const cutoff = `${cutoffDate.getFullYear()}-${String(cutoffDate.getMonth() + 1).padStart(2, "0")}-${String(cutoffDate.getDate()).padStart(2, "0")}`;
    const last7 = items.filter((item) => String(item.record_date) >= cutoff).slice(0, 7);
    const hours = last7.filter((item) => item.hours).map((item) => num(item.hours));
    const avg = hours.length ? Math.round((hours.reduce((sum, value) => sum + value, 0) / hours.length) * 10) / 10 : null;
    const hits = last7.filter((item) => item.achieved).length;
    return (
      <div>
        <div className="stat-strip">
          <div className="stat">
            <span className="stat-label">近 7 天平均睡眠</span>
            <b>
              {avg ?? "—"}
              <i>小时</i>
            </b>
            <span className="stat-hint">只统计有记录的日期</span>
          </div>
          <div className="stat">
            <span className="stat-label">起床达标</span>
            <b>
              {hits}
              <i>天</i>
            </b>
            <span className="stat-hint">{last7.length ? `${Math.round((hits / last7.length) * 100)}% 达标` : "还没有打卡"}</span>
          </div>
          <div className="stat-actions">
            <ViewToggle mode={view} onChange={setView} />
            <button type="button" disabled={punching} onClick={() => void punch("wake")}>
              起床打卡
            </button>
            <button type="button" className="primary" disabled={punching} onClick={() => void punch("sleep")}>
              睡前打卡
            </button>
          </div>
        </div>
        {items.length === 0 ? (
          <Empty title="还没有睡眠记录" body="平时点打卡，这里看历史、补卡。" action={() => ctx.openForm(module)} examples={["11 月 24 日 · 睡 00:40 → 起 07:30 · 6.8 小时"]} />
        ) : view === "cards" ? (
          <div className="list-grid is-sleep">
            {items.map((item) => (
              <article className="list-card sleep-card" key={String(item.id)}>
                <div className="lc-top">
                  <div className="lc-title">{fmtDay(item.record_date)}</div>
                  <span className={`tag ${item.achieved ? "ok" : "warn"}`}>{item.achieved ? "达标" : "未达标"}</span>
                </div>
                <div className="sleep-time">
                  {String(item.bed_time || "--:--")}
                  <i>→</i>
                  {String(item.wake_time || "--:--")}
                </div>
                <div className="lc-meta">
                  <span className="lc-meta-text">{item.hours ? `${item.hours} 小时` : "还没有睡眠时长"}</span>
                  <div className="lc-actions">
                    <button type="button" className="ghost" onClick={() => ctx.openForm(module, item)}>
                      编辑
                    </button>
                    <button type="button" className="ghost danger-text" onClick={() => void remove(item)}>
                      删除
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="stack">
            {items.map((item) => (
              <div className="panel row-panel" key={String(item.id)}>
                <div className="row-copy">
                  <div className="t">
                    {fmtDay(item.record_date)} · {String(item.bed_time || "--:--")} → {String(item.wake_time || "--:--")}
                  </div>
                  <div className="s">{item.hours ? `${item.hours} 小时` : "还没有睡眠时长"}</div>
                </div>
                <span className={`tag ${item.achieved ? "ok" : "warn"}`}>{item.achieved ? "达标" : "未达标"}</span>
                <div className="row-actions">
                  <button type="button" className="ghost" onClick={() => ctx.openForm(module, item)}>
                    编辑
                  </button>
                  <button type="button" className="ghost danger-text" onClick={() => void remove(item)}>
                    删除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (module === "focus" || module === "workouts") {
    const monthItems = items.filter((item) => String(item[module === "focus" ? "session_date" : "workout_date"]) >= monthStart());
    const minutes = monthItems.reduce((sum, item) => sum + num(item.minutes), 0);
    return (
      <div>
        <div className="stat-strip">
          <div className="stat">
            <span className="stat-label">{module === "focus" ? "本月专注" : "本月训练"}</span>
            <b>
              {module === "focus" ? Math.round((minutes / 60) * 10) / 10 : monthItems.length}
              <i>{module === "focus" ? "小时" : "次"}</i>
            </b>
            <span className="stat-hint">{module === "focus" ? `${monthItems.length} 段` : `累计 ${minutes} 分钟`}</span>
          </div>
          <div className="stat">
            <span className="stat-label">记录总数</span>
            <b>
              {items.length}
              <i>条</i>
            </b>
            <span className="stat-hint">{module === "focus" ? "一段一记" : "一周三次就够"}</span>
          </div>
          <div className="stat-actions">
            <ViewToggle mode={view} onChange={setView} />
            <button type="button" className="primary" onClick={() => ctx.openForm(module)}>
              ＋ {MODULE_LABELS[module]}
            </button>
          </div>
        </div>
        {items.length === 0 ? (
          <Empty title={`还没有${MODULE_LABELS[module]}`} body={module === "focus" ? "一段 45 分钟起算，学完顺手写收获。" : "练完顺手记一笔，不用写长。"} action={() => ctx.openForm(module)} examples={module === "focus" ? ["拆解 12 月投放预算 · 60 分钟", "《组织行为学》第 3 章 · 45 分钟 · 收获 + 怎么用"] : ["力量训练 45 分钟 · 中等强度"]} />
        ) : view === "cards" ? (
          <div className="list-grid is-record">
            {items.map((item) => {
              const title =
                module === "focus" ? String(item.item || "未填事项") : Array.isArray(item.items) ? item.items.join(" / ") : "训练";
              const parts = [
                fmtDay(item.session_date || item.workout_date),
                String(item.type || item.intensity || ""),
                item.minutes ? `${item.minutes} 分钟` : "",
                module === "workouts" && item.calories ? `${item.calories} 千卡` : "",
              ].filter(Boolean);
              const extra = module === "focus" ? item.takeaway : item.note;
              return (
                <article className="list-card" key={String(item.id)}>
                  <div className="lc-top">
                    <div className="lc-title">{title}</div>
                  </div>
                  <div className="lc-meta">
                    <span className="lc-meta-text">
                      {parts.map((part, index) => (
                        <Fragment key={`${part}-${index}`}>
                          {index ? <i>·</i> : null}
                          <span>{part}</span>
                        </Fragment>
                      ))}
                    </span>
                    <div className="lc-actions">
                      <button type="button" className="ghost" onClick={() => ctx.openForm(module, item)}>
                        编辑
                      </button>
                      <button type="button" className="ghost danger-text" onClick={() => void remove(item)}>
                        删除
                      </button>
                    </div>
                  </div>
                  {extra ? <p className="lc-note">{String(extra)}</p> : null}
                </article>
              );
            })}
          </div>
        ) : (
          <div className="stack">
            {items.map((item) => {
              const title =
                module === "focus" ? String(item.item || "未填事项") : Array.isArray(item.items) ? item.items.join(" / ") : "训练";
              return (
                <div className="panel row-panel" key={String(item.id)}>
                  <div className="row-copy">
                    <div className="t">{title}</div>
                    <div className="s">
                      {fmtDay(item.session_date || item.workout_date)} · {String(item.type || item.intensity || "")}
                      {item.minutes ? ` · ${item.minutes} 分钟` : ""}
                      {module === "workouts" && item.calories ? ` · ${item.calories} 千卡` : ""}
                      {item.takeaway ? ` · ${String(item.takeaway)}` : ""}
                      {module === "workouts" && item.note ? ` · ${String(item.note)}` : ""}
                    </div>
                  </div>
                  <div className="row-actions">
                    <button type="button" className="ghost" onClick={() => ctx.openForm(module, item)}>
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

  if (module === "money") {
    const accounts = ["全部", "支付宝", "微信", "现金", "银行卡一", "银行卡二", "银行卡三"];
    const visible = items.filter((item) => account === "全部" || item.account === account);
    // 合计只算每个账户最新月份的期末，避免把历史月份重复相加
    const latestByAccount = new Map<string, RecordItem>();
    for (const item of items) {
      const key = String(item.account || "未填账户");
      const current = latestByAccount.get(key);
      if (!current || String(item.month) > String(current.month)) latestByAccount.set(key, item);
    }
    // 个人总余额：各账户最新月份的期末自动加总（与筛选无关，筛选只影响下面的列表）
    const total = Array.from(latestByAccount.values()).reduce((sum, item) => sum + num(item.closing), 0);
    const breakdown = Array.from(latestByAccount.entries())
      .map(([name, row]) => `${name} ¥${num(row.closing).toLocaleString("zh-CN")}`)
      .join(" · ");
    return (
      <div>
        <div className="panel">
          <div className="panel-head">
            <div>
              <h3>账户余额</h3>
              <div className="sub">每月只填期初与期末，净变动自动算</div>
            </div>
            <button type="button" className="primary" onClick={() => ctx.openForm(module)}>＋ 记这个月</button>
          </div>
          <div className="panel-body">
            {latestByAccount.size > 0 ? (
              <div className="fin-total">
                <div className="ft-top">
                  <span>个人总余额</span>
                  <i>各账户最新余额自动加总 · 不用自己算</i>
                </div>
                <div className="ft-value">¥{total.toLocaleString("zh-CN")}</div>
                <div className="ft-accounts">{breakdown}</div>
              </div>
            ) : (
              <div className="fin-sum">
                <b>¥0</b>
                <span>还没有账户记录</span>
              </div>
            )}
            <div className="chips">
              {accounts.map((name) => (
                <button type="button" key={name} className={`chip ${account === name ? "on" : ""}`} onClick={() => setAccount(name)}>
                  {name}
                </button>
              ))}
            </div>
            <div style={{ marginTop: 10 }}>
              {visible.length === 0 ? (
                <Empty title="这个账户还没有记录" body="月底花两分钟填两个数：月初余额、月末余额。" action={() => ctx.openForm(module)} examples={["11 月 · 支付宝 · 期初 ¥12,000 → 期末 ¥13,400"]} />
              ) : (
                <div className="money-scroll">
                  <div className="money-table">
                    <div className="money-head">
                      <span className="h-acct">账户</span>
                      <span className="h-month">月份</span>
                      <span className="num h-open">期初</span>
                      <span className="num h-close">期末</span>
                      <span className="num h-net">净变动</span>
                      <span className="h-note">备注</span>
                      <span />
                    </div>
                    {visible.map((item) => {
                      const net = num(item.net);
                      return (
                        <div className="money-row" key={String(item.id)}>
                          <span className="m-acct">{String(item.account)}</span>
                          <span className="m-month">{String(item.month).slice(0, 7)}</span>
                          <span className="num m-open">¥{num(item.opening).toLocaleString("zh-CN")}</span>
                          <span className="num m-close">¥{num(item.closing).toLocaleString("zh-CN")}</span>
                          <b className={`num m-net ${net >= 0 ? "up" : "down"}`}>
                            {net >= 0 ? "+" : ""}
                            {net.toLocaleString("zh-CN")}
                          </b>
                          <span className="m-note">{item.note ? String(item.note) : ""}</span>
                          <span className="m-actions">
                            <button type="button" className="ghost" onClick={() => ctx.openForm(module, item)}>
                              编辑
                            </button>
                            <button type="button" className="ghost danger-text" onClick={() => void remove(item)}>
                              删除
                            </button>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return null;
}

function Empty({
  title,
  body,
  action,
  examples,
}: {
  title: string;
  body: string;
  action: () => void;
  examples?: string[];
}) {
  return (
    <div className="panel empty">
      <b>{title}</b>
      <p>{body}</p>
      {examples?.length ? (
        <div className="ex-list">
          {examples.map((example) => (
            <span key={example}>{example}</span>
          ))}
        </div>
      ) : null}
      <button type="button" className="primary" onClick={action}>
        记第一条
      </button>
    </div>
  );
}
