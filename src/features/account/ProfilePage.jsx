import { useMemo, useState } from "react";
import {
  Flame,
  Trophy,
  Search,
  BookOpen,
  Layers,
  LogOut,
  Play,
  Calendar,
  CheckCircle2,
} from "lucide-react";
import GoogleSignIn from "../auth/GoogleSignIn";
import "./ProfilePage.css";

const RANGES = [7, 14, 30];
const WEEKDAYS = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];
const FULL_WEEKDAYS = [
  "Chủ nhật",
  "Thứ hai",
  "Thứ ba",
  "Thứ tư",
  "Thứ năm",
  "Thứ sáu",
  "Thứ bảy",
];

function parseIsoDay(iso) {
  if (typeof iso === "string" && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  }
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
}

function toIsoDay(utcDate) {
  const y = utcDate.getUTCFullYear();
  const m = String(utcDate.getUTCMonth() + 1).padStart(2, "0");
  const d = String(utcDate.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addUtcDays(utcDate, delta) {
  const copy = new Date(utcDate.getTime());
  copy.setUTCDate(copy.getUTCDate() + delta);
  return copy;
}

function formatShortDate(utcDate) {
  return `${String(utcDate.getUTCDate()).padStart(2, "0")}/${String(
    utcDate.getUTCMonth() + 1,
  ).padStart(2, "0")}`;
}

function formatFullDate(utcDate) {
  const weekday = FULL_WEEKDAYS[utcDate.getUTCDay()];
  return `${weekday}, ${formatShortDate(utcDate)}/${utcDate.getUTCFullYear()}`;
}

function ceilNice(value) {
  if (value <= 5) return 5;
  if (value <= 10) return Math.ceil(value / 2) * 2;
  if (value <= 50) return Math.ceil(value / 10) * 10;
  return Math.ceil(value / 20) * 20;
}

function buildDailySeries(todayIso, dailyReviews, days) {
  const map = new Map();
  if (Array.isArray(dailyReviews)) {
    for (const item of dailyReviews) {
      if (item?.date) map.set(item.date, Number(item.count) || 0);
    }
  }
  const end = parseIsoDay(todayIso);
  const series = [];
  for (let i = days - 1; i >= 0; i -= 1) {
    const dt = addUtcDays(end, -i);
    const iso = toIsoDay(dt);
    series.push({
      iso,
      date: dt,
      label: formatShortDate(dt),
      weekday: WEEKDAYS[dt.getUTCDay()],
      fullDate: formatFullDate(dt),
      dayNumber: dt.getUTCDate(),
      count: map.get(iso) || 0,
      isToday: i === 0,
    });
  }
  return series;
}

export default function ProfilePage({
  user,
  study,
  accountBusy,
  accountError,
  onLogin,
  onLogout,
  go,
}) {
  const [range, setRange] = useState(14);
  const [selectedIso, setSelectedIso] = useState(null);

  const series = useMemo(
    () => buildDailySeries(study?.today, study?.dailyReviews, range),
    [study?.today, study?.dailyReviews, range],
  );

  const strip14 = useMemo(
    () => buildDailySeries(study?.today, study?.dailyReviews, 14),
    [study?.today, study?.dailyReviews],
  );

  if (accountBusy || !user) {
    return (
      <section className="panel login-page">
        <h1>{user ? "Tài khoản" : "Đăng nhập Google"}</h1>
        {accountBusy ? (
          <p role="status">Đang kiểm tra tài khoản…</p>
        ) : (
          <>
            <p>
              Đăng nhập để đồng bộ lịch sử tra từ, thống kê học tập và chuỗi
              ngày học trên mọi thiết bị.
            </p>
            <GoogleSignIn onSuccess={onLogin} />
            <button className="text-button" onClick={() => go("search")}>
              Tiếp tục tra từ không đăng nhập
            </button>
          </>
        )}
        {accountError && (
          <p role="alert" className="notice error">
            {accountError}
          </p>
        )}
      </section>
    );
  }

  const streak = Number(study?.streak) || 0;
  const longestStreak = Number(study?.longestStreak) || 0;
  const lookupCount = Number(study?.lookupCount) || 0;
  const totalReviews = Number(study?.totalReviews) || 0;
  const reviewedToday = Number(study?.reviewedToday) || 0;
  const cards = Number(study?.cards) || 0;
  const decks = Number(study?.decks) || 0;
  const due = Number(study?.due) || 0;
  const studyDaysCount = Array.isArray(study?.studyDays)
    ? study.studyDays.length
    : 0;

  const periodTotal = series.reduce((sum, item) => sum + item.count, 0);
  const periodMax = series.reduce((max, item) => Math.max(max, item.count), 0);
  const maxScale = ceilNice(periodMax);
  const midScale = Math.round(maxScale / 2);

  const activePoint =
    series.find((p) => p.iso === selectedIso) || series[series.length - 1];

  const labelStep = range === 30 ? 5 : range === 14 ? 2 : 1;
  const initial = (user.displayName || user.email || "K")
    .trim()
    .charAt(0)
    .toUpperCase();

  return (
    <div className="profile-dashboard">
      {/* Hero Banner */}
      <header className="profile-hero">
        <div className="profile-hero-main">
          <div className="profile-avatar-lg" aria-hidden="true">
            {initial}
          </div>
          <div className="profile-identity">
            <h1>{user.displayName}</h1>
            {user.email && <p className="profile-email">{user.email}</p>}
            <div
              className={`profile-streak-pill${streak > 0 ? " is-lit" : ""}`}
            >
              <Flame size={16} aria-hidden="true" />
              <span>
                {streak > 0
                  ? `Chuỗi ${streak} ngày liên tiếp`
                  : "Chưa có chuỗi ngày học"}
              </span>
            </div>
          </div>
        </div>
        <div className="profile-hero-actions">
          <button
            className="profile-btn-primary"
            onClick={() => go("review")}
          >
            <Play size={16} aria-hidden="true" />
            <span>Ôn tập ngay{due > 0 ? ` (${due})` : ""}</span>
          </button>
          <button className="profile-btn-secondary" onClick={onLogout}>
            <LogOut size={16} aria-hidden="true" />
            <span>Đăng xuất</span>
          </button>
        </div>
      </header>

      {accountError && (
        <p role="alert" className="notice error">
          {accountError}
        </p>
      )}

      {/* 4 KPI Stat Cards */}
      <section className="profile-kpi-grid" aria-label="Chỉ số học tập chính">
        <article
          className="kpi-card is-flame"
          data-active={streak > 0 ? "true" : "false"}
        >
          <div className="kpi-icon" aria-hidden="true">
            <Flame size={22} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Chuỗi học liên tục</span>
            <strong className="kpi-value">
              {streak} <small>ngày</small>
            </strong>
            <span className="kpi-caption">
              {reviewedToday > 0
                ? "Đã giữ lửa hôm nay"
                : streak > 0
                  ? "Ôn 1 thẻ để giữ lửa"
                  : "Bắt đầu chuỗi hôm nay"}
            </span>
          </div>
        </article>

        <article className="kpi-card is-gold">
          <div className="kpi-icon" aria-hidden="true">
            <Trophy size={22} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Chuỗi dài nhất</span>
            <strong className="kpi-value">
              {longestStreak} <small>ngày</small>
            </strong>
            <span className="kpi-caption">
              Tổng {studyDaysCount} ngày đã học
            </span>
          </div>
        </article>

        <article className="kpi-card is-emerald">
          <div className="kpi-icon" aria-hidden="true">
            <Search size={22} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Tổng số từ đã tra</span>
            <strong className="kpi-value">
              {lookupCount} <small>từ</small>
            </strong>
            <span className="kpi-caption">Mục từ đã mở tra cứu</span>
          </div>
        </article>

        <article className="kpi-card is-forest">
          <div className="kpi-icon" aria-hidden="true">
            <BookOpen size={22} />
          </div>
          <div className="kpi-body">
            <span className="kpi-label">Tổng lượt đã học</span>
            <strong className="kpi-value">
              {totalReviews} <small>lượt</small>
            </strong>
            <span className="kpi-caption">
              {cards} thẻ · {decks} bộ thẻ
            </span>
          </div>
        </article>
      </section>

      {/* Daily Study Bar Chart */}
      <section className="panel profile-chart-card">
        <div className="profile-chart-head">
          <div>
            <h2>Thống kê số từ đã học hàng ngày</h2>
            <p className="muted small">
              Hôm nay: <b>{reviewedToday}</b> · Trong {range} ngày:{" "}
              <b>{periodTotal}</b> · Cao nhất: <b>{periodMax}</b>
            </p>
          </div>
          <div
            className="chart-range-tabs"
            role="group"
            aria-label="Khoảng thời gian biểu đồ"
          >
            {RANGES.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={range === days}
                onClick={() => {
                  setRange(days);
                  setSelectedIso(null);
                }}
              >
                {days} ngày
              </button>
            ))}
          </div>
        </div>

        {activePoint && (
          <div className="chart-readout" aria-live="polite">
            <span className="chart-readout-date">
              <Calendar size={14} aria-hidden="true" />
              {activePoint.fullDate}
              {activePoint.isToday ? " (Hôm nay)" : ""}
            </span>
            <strong className="chart-readout-value">
              {activePoint.count} từ đã học
            </strong>
          </div>
        )}

        <div
          className={`study-chart range-${range}`}
          role="img"
          aria-label={`Biểu đồ số từ đã học trong ${range} ngày gần đây, tổng cộng ${periodTotal} lượt`}
        >
          <div className="chart-y-axis" aria-hidden="true">
            <span>{maxScale}</span>
            <span>{midScale}</span>
            <span>0</span>
          </div>

          <div className="chart-plot">
            <div className="chart-gridlines" aria-hidden="true">
              <span />
              <span />
              <span />
            </div>

            <div className="chart-bars">
              {series.map((item, idx) => {
                const heightPct =
                  item.count > 0
                    ? Math.max(8, Math.round((item.count / maxScale) * 100))
                    : 0;
                const showLabel =
                  idx === 0 ||
                  idx === series.length - 1 ||
                  (series.length - 1 - idx) % labelStep === 0;
                const isSelected = activePoint?.iso === item.iso;

                return (
                  <button
                    key={item.iso}
                    type="button"
                    className={`chart-col${item.isToday ? " is-today" : ""}${isSelected ? " is-selected" : ""}${item.count > 0 ? " has-data" : ""}`}
                    onMouseEnter={() => setSelectedIso(item.iso)}
                    onFocus={() => setSelectedIso(item.iso)}
                    onClick={() => setSelectedIso(item.iso)}
                    aria-label={`${item.fullDate}: ${item.count} từ đã học`}
                  >
                    <span className="chart-bar-track">
                      <span
                        className="chart-bar-fill"
                        style={{ height: `${heightPct}%` }}
                      />
                    </span>
                    <span className="chart-x-label" aria-hidden="true">
                      {showLabel ? item.label : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {periodTotal === 0 && (
          <div className="chart-empty-note">
            <span>
              Chưa có lượt ôn nào trong {range} ngày gần đây. Ôn vài thẻ để biểu
              đồ sáng lên nhé!
            </span>
            <button
              type="button"
              className="secondary"
              onClick={() => go("review")}
            >
              Ôn tập ngay
            </button>
          </div>
        )}
      </section>

      {/* Bottom 2-Column Insights */}
      <div className="profile-bottom-grid">
        <section className="panel profile-activity-card">
          <h3>Nhịp học 14 ngày gần nhất</h3>
          <p className="muted small">
            Mỗi ô sáng là một ngày bạn đã hoàn thành ít nhất 1 lượt ôn tập.
          </p>
          <div className="streak-strip" role="list">
            {strip14.map((day) => (
              <div
                key={day.iso}
                role="listitem"
                className={`streak-cell${day.count > 0 ? " is-done" : ""}${day.isToday ? " is-today" : ""}`}
                title={`${day.fullDate}: ${day.count} lượt`}
              >
                <span className="streak-cell-wd">{day.weekday}</span>
                <span className="streak-cell-num">{day.dayNumber}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="panel profile-decks-card">
          <h3>Bộ thẻ &amp; mục tiêu hôm nay</h3>
          <ul className="profile-mini-list">
            <li>
              <span>
                <CheckCircle2 size={16} aria-hidden="true" />
                Đã ôn hôm nay
              </span>
              <strong>{reviewedToday} lượt</strong>
            </li>
            <li>
              <span>
                <Flame size={16} aria-hidden="true" />
                Cần ôn hôm nay
              </span>
              <strong className={due > 0 ? "text-amber" : ""}>{due} thẻ</strong>
            </li>
            <li>
              <span>
                <BookOpen size={16} aria-hidden="true" />
                Tổng thẻ đã lưu
              </span>
              <strong>{cards} thẻ</strong>
            </li>
            <li>
              <span>
                <Layers size={16} aria-hidden="true" />
                Số bộ thẻ
              </span>
              <strong>{decks} bộ</strong>
            </li>
          </ul>
          <div className="profile-card-actions">
            <button
              type="button"
              className="secondary"
              onClick={() => go("decks")}
            >
              Mở bộ thẻ
            </button>
            <button
              type="button"
              className="primary"
              onClick={() => go("review")}
            >
              Bắt đầu ôn tập
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
