# k6 の生データを除き、danbench の集計だけを表示する。
def number_or_dash:
  if type == "number" then (. * 100 | round / 100 | tostring) else "—" end;
def cell:
  tostring | gsub("[\r\n|]"; " ") | @html;

map(select(.totals and .scenario)) | sort_by(.time) |
if length == 0 then "danbench の集計がありません。実行ログを確認してください。"
else
  "試験 | 参加者 | 判定 | 投稿成功 / 試行 | 配信 / 期待 | 登壇者 P95 (ms) | CPU 平均 (%) | RSS 最大 (MiB)",
  "---|---:|---|---:|---:|---:|---:|---:",
  (.[] | [
    (.scenario | cell), (.users | number_or_dash),
    (if .ok then "✅ PASS" else "❌ FAIL" end),
    "\(.totals.posted | number_or_dash) / \(.totals.attempts | number_or_dash)",
    "\(.totals.received | number_or_dash) / \(.totals.expected | number_or_dash)",
    (.latency.dan_presenter.p95 | number_or_dash),
    (.resources.cpu.mean | number_or_dash), (.resources.rss.peak | number_or_dash)
  ] | join(" | ")),
  "",
  "CPU は1コアを100%として計測。— は未計測です。",
  (.[] | select(.ok != true) | "\n- **\(.scenario | cell)**　\(.failure | cell)")
end
